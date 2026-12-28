import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Layers } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import {
  ADMIN_DIST_FIELDS,
  ECMP_ALGORITHMS,
  NEXT_HOP_OPTIONS,
  ROUTE_TABLE_OPTIONS,
  applyVrEditor,
  collectVrInterfaceOptions,
  defaultVrEditorState,
  isRoutingVrInterface,
  readVrEditorState,
  validateVrEditorState,
  type EcmpWeightDraft,
  type InterfaceOption,
  type RipExportRuleDraft,
  type RipInterfaceDraft,
  type RipRedistProfileDraft,
  type MonitorDestinationDraft,
  type OspfAreaDraft,
  type OspfInterfaceDraft,
  type Ospfv3AreaDraft,
  type Ospfv3InterfaceDraft,
  type MulticastSsmDraft,
  type MulticastSptDraft,
  type MulticastExternalRpDraft,
  type MulticastInterfaceGroupDraft,
  type MulticastAsmRuleDraft,
  type MulticastSsmGroupRuleDraft,
  type BgpPeerDraft,
  type BgpPeerGroupDraft,
  type BgpRedistRuleDraft,
  type BgpAggregationDraft,
  type BgpPolicyRuleDraft,
  type StaticRouteDraft,
  type VrEditorState
} from './VirtualRoutersPage'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'
import './classic-network-detail.css'
import './ClassicVirtualRoutersDetail.css'

const DEVICE_NAME = 'localhost.localdomain'
const VR_BASE = `/config/devices/entry[@name='${DEVICE_NAME}']/network/virtual-router`
const VR_STEPS: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'virtual-router' }]
const IFACE_STEPS: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }]
const VR_DETAIL_TABS: Array<{ key: VrDetailTab; en: string; zh: string }> = [
  { key: 'router', en: 'Router Settings', zh: '路由器设置' },
  { key: 'static', en: 'Static Routes', zh: '静态路由' },
  { key: 'redist', en: 'Redistribution Profile', zh: '重分发配置文件' },
  { key: 'rip', en: 'RIP', zh: 'RIP' },
  { key: 'ospf', en: 'OSPF', zh: 'OSPF' },
  { key: 'ospfv3', en: 'OSPFv3', zh: 'OSPFv3' },
  { key: 'bgp', en: 'BGP', zh: 'BGP' },
  { key: 'multicast', en: 'Multicast', zh: '组播' }
]

type VrDetailTab = 'router' | 'static' | 'redist' | 'rip' | 'ospf' | 'ospfv3' | 'bgp' | 'multicast'

type VrSubTabDef = { key: string; en: string; zh: string }
const VR_SUBTABS: Record<VrDetailTab, VrSubTabDef[]> = {
  router: [
    { key: 'general', en: 'General', zh: '常规' },
    { key: 'ecmp', en: 'ECMP', zh: 'ECMP' }
  ],
  static: [
    { key: 'ipv4', en: 'IPv4', zh: 'IPv4' },
    { key: 'ipv6', en: 'IPv6', zh: 'IPv6' }
  ],
  redist: [
    { key: 'ipv4', en: 'IPv4', zh: 'IPv4' },
    { key: 'ipv6', en: 'IPv6', zh: 'IPv6' }
  ],
  rip: [
    { key: 'interfaces', en: 'Interfaces', zh: '接口' },
    { key: 'timers', en: 'Timers', zh: '计时器' },
    { key: 'auth', en: 'Auth Profiles', zh: '认证配置文件' },
    { key: 'export', en: 'Export Rules', zh: '导出规则' }
  ],
  ospf: [
    { key: 'areas', en: 'Areas', zh: '区域' },
    { key: 'auth', en: 'Auth Profiles', zh: '认证配置文件' },
    { key: 'export', en: 'Export Rules', zh: '导出规则' },
    { key: 'advanced', en: 'Advanced', zh: '高级' }
  ],
  ospfv3: [
    { key: 'areas', en: 'Areas', zh: '区域' },
    { key: 'auth', en: 'Auth Profiles', zh: '认证配置文件' },
    { key: 'export', en: 'Export Rules', zh: '导出规则' },
    { key: 'advanced', en: 'Advanced', zh: '高级' }
  ],
  bgp: [
    { key: 'general', en: 'General', zh: '常规' },
    { key: 'advanced', en: 'Advanced', zh: '高级' },
    { key: 'peer-group', en: 'Peer Group', zh: '对等体组' },
    { key: 'import', en: 'Import', zh: '导入' },
    { key: 'export', en: 'Export', zh: '导出' },
    { key: 'conditional', en: 'Conditional Adv', zh: '条件通告' },
    { key: 'aggregate', en: 'Aggregate', zh: '聚合' },
    { key: 'redist-rules', en: 'Redist Rules', zh: '重分发规则' }
  ],
  multicast: [
    { key: 'rp', en: 'Rendezvous Point', zh: '汇聚点' },
    { key: 'interfaces', en: 'Interfaces', zh: '接口' },
    { key: 'spt', en: 'SPT Threshold', zh: 'SPT 阈值' },
    { key: 'ssm', en: 'Source Specific Address Space', zh: '源特定地址空间' },
    { key: 'advanced', en: 'Advanced', zh: '高级' }
  ]
}

interface VrRow {
  key: string
  name: string
  entry: XmlElement
  data: Pick<VrEditorState, 'members' | 'routes' | 'ecmpEnabled' | 'ecmpAlgorithm'>
}

export function ClassicVirtualRoutersPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<InterfaceOption[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<VrEditorState | null>(null)
  const [pmRouteKey, setPmRouteKey] = useState('')
  const [mcastGroupKey, setMcastGroupKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [detailTab, setDetailTab] = useState<VrDetailTab>('router')
  const [detailSubTab, setDetailSubTab] = useState('general')

  const nextKey = useCallback((): string => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, [])
  const selectedMcastGroup = editor ? editor.multicastInterfaceGroups.find((group) => group.key === mcastGroupKey) ?? editor.multicastInterfaceGroups[0] ?? null : null
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  const selectDetailTab = (tab: VrDetailTab): void => {
    setDetailTab(tab)
    setDetailSubTab(VR_SUBTABS[tab][0]?.key ?? '')
    setPmRouteKey('')
  }
  const selectSubTab = (key: string): void => {
    setDetailSubTab(key)
    if (detailTab === 'static') setPmRouteKey('')
  }
  const activeSubtabs = VR_SUBTABS[detailTab]
  const staticFamily: StaticRouteDraft['family'] = detailSubTab === 'ipv6' ? 'ipv6' : 'ipv4'
  const redistFamily: 'ipv4' | 'ipv6' = detailSubTab === 'ipv6' ? 'ipv6' : 'ipv4'
  const activeRedistProfiles = editor ? (redistFamily === 'ipv6' ? editor.ripRedistProfilesIpv6 : editor.ripRedistProfiles) : []
  const allRedistProfiles = editor ? [...editor.ripRedistProfiles, ...editor.ripRedistProfilesIpv6] : []
  const activeStaticRoutes = editor ? editor.routes.filter((route) => route.family === staticFamily) : []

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
        const [vrResult, ifaceResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: VR_BASE })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        setEntries((parseConfigResponse(vrResult.raw, VR_STEPS)?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const ifaceNode = parseConfigResponse(ifaceResult.raw, IFACE_STEPS)
        setInterfaces(ifaceNode ? collectVrInterfaceOptions(ifaceNode) : [])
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
  }, [reloadKey])

  const routingInterfaces = useMemo(() => interfaces.filter(isRoutingVrInterface), [interfaces])
  const routingInterfaceNames = useMemo(() => routingInterfaces.map((item) => item.name), [routingInterfaces])

  const rows = useMemo<VrRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return [...entries]
      .sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
      .map((entry) => {
        const name = entry.attributes.name ?? ''
        const data = readVrEditorState(entry, () => 'row')
        return { key: name, name, entry, data }
      })
      .filter(({ name, data }) => !needle || [name, ...data.members, ...data.routes.map((route) => `${route.name} ${route.destination} ${route.nextHopIp}`)].join(' ').toLowerCase().includes(needle))
  }, [entries, query])

  const selectedEntries = useMemo(() => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')), [entries, selectedKeys])

  const runtimeInfo = (): void => {
    notify(isEnglish ? 'Runtime routing statistics are available from the original Web UI.' : '运行时路由统计请在原版 Web UI 中查看。', 'info')
  }
  const configurationText = (row: VrRow): string => {
    const staticRoutes = `${isEnglish ? 'Static Routes' : '静态路由'}: ${row.data.routes.length}`
    const ecmp = `${isEnglish ? 'ECMP status' : 'ECMP 状态'}: ${row.data.ecmpEnabled ? (isEnglish ? 'Enabled' : '启用') : (isEnglish ? 'Disabled' : '禁用')}`
    return `${staticRoutes}\n${ecmp}`
  }
  const columns = useMemo(
    () => [
      {
        key: 'name',
        label: isEnglish ? 'NAME' : '名称',
        width: 145,
        render: (row: VrRow) => (
          <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row.entry) }}>{row.name}</button>
        )
      },
      {
        key: 'interfaces',
        label: isEnglish ? 'INTERFACES' : '接口',
        width: 155,
        multiline: true,
        render: (row: VrRow) => row.data.members.length > 0
          ? <div className="cwui-vr-member-list">{row.data.members.map((member) => <div key={member}>{member}</div>)}</div>
          : '—'
      },
      {
        key: 'configuration',
        label: isEnglish ? 'CONFIGURATION' : '配置',
        width: 190,
        multiline: true,
        render: (row: VrRow) => <div className="cwui-vr-config-summary">{configurationText(row).split('\n').map((line) => <div key={line}>{line}</div>)}</div>
      },
      { key: 'rip', label: 'RIP', width: 65, render: () => '' },
      { key: 'ospf', label: 'OSPF', width: 65, render: () => '' },
      { key: 'ospfv3', label: 'OSPFV3', width: 70, render: () => '' },
      { key: 'bgp', label: 'BGP', width: 65, render: () => '' },
      { key: 'multicast', label: 'MULTICAST', width: 85, render: () => '' },
      {
        key: 'runtime',
        label: isEnglish ? 'RUNTIME STATS' : '运行时统计',
        width: 125,
        render: () => <button type="button" className="cwui-link" onClick={runtimeInfo}>{isEnglish ? 'More Runtime Stats' : '更多运行时统计'}</button>
      }
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isEnglish]
  )
  const exportCsv = (): void => {
    const header = ['Name', 'Interfaces', 'Configuration', 'RIP', 'OSPF', 'OSPFv3', 'BGP', 'Multicast', 'Runtime Stats']
    const lines = rows.map((row) => [
      row.name,
      row.data.members.join(' '),
      `${isEnglish ? 'Static Routes' : '静态路由'}: ${row.data.routes.length}; ${isEnglish ? 'ECMP status' : 'ECMP 状态'}: ${row.data.ecmpEnabled ? (isEnglish ? 'Enabled' : '启用') : (isEnglish ? 'Disabled' : '禁用')}`,
      '', '', '', '', '',
      isEnglish ? 'More Runtime Stats' : '更多运行时统计'
    ].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'virtual-routers.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultVrEditorState(), entry: null })
    setPmRouteKey('')
    setDetailTab('router')
    setDetailSubTab('general')
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({
      isNew: false,
      originalName: name,
      name,
      ...readVrEditorState(entry, nextKey),
      entry: cloneElement(entry)
    })
    setPmRouteKey('')
    setDetailTab('router')
    setDetailSubTab('general')
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }

  const updateEditor = (patch: Partial<VrEditorState>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const addRoute = (family: StaticRouteDraft['family'] = 'ipv4'): void => {
    if (!editor) return
    const route: StaticRouteDraft = { key: `route-${nextKey()}`, family, name: '', destination: '', nextHop: 'ip', nextHopIp: '', iface: '', metric: '', adminDist: '', routeTable: 'unicast', pathMonitorEnabled: false, pathMonitorFailureCondition: 'any', pathMonitorHoldTime: '2', monitorDestinations: [] }
    updateEditor({ routes: [...editor.routes, route] })
  }

  const updateRoute = (key: string, patch: Partial<StaticRouteDraft>): void => {
    if (!editor) return
    updateEditor({ routes: editor.routes.map((route) => (route.key === key ? { ...route, ...patch } : route)) })
  }

  const removeRoute = (key: string): void => {
    if (!editor) return
    updateEditor({ routes: editor.routes.filter((route) => route.key !== key) })
  }

  const pmRoute = editor?.routes.find((route) => route.key === pmRouteKey) ?? null

  const updatePmRoute = (patch: Partial<StaticRouteDraft>): void => {
    if (!editor || !pmRoute) return
    updateEditor({ routes: editor.routes.map((route) => (route.key === pmRoute.key ? { ...route, ...patch } : route)) })
  }

  const addPathMonitorDestination = (): void => {
    if (!pmRoute) return
    updatePmRoute({ monitorDestinations: [...pmRoute.monitorDestinations, { key: `monitor-${nextKey()}`, name: '', enable: true, source: '', destination: '', interval: '3', count: '5' }] })
  }

  const updatePathMonitorDestination = (key: string, patch: Partial<MonitorDestinationDraft>): void => {
    if (!pmRoute) return
    updatePmRoute({ monitorDestinations: pmRoute.monitorDestinations.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removePathMonitorDestination = (key: string): void => {
    if (!pmRoute) return
    updatePmRoute({ monitorDestinations: pmRoute.monitorDestinations.filter((row) => row.key !== key) })
  }

  const addWeight = (): void => {
    if (!editor) return
    const weight: EcmpWeightDraft = { key: `weight-${nextKey()}`, iface: editor.members[0] ?? '', weight: '100' }
    updateEditor({ ecmpWeights: [...editor.ecmpWeights, weight] })
  }

  const updateWeight = (key: string, patch: Partial<EcmpWeightDraft>): void => {
    if (!editor) return
    updateEditor({ ecmpWeights: editor.ecmpWeights.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeWeight = (key: string): void => {
    if (!editor) return
    updateEditor({ ecmpWeights: editor.ecmpWeights.filter((row) => row.key !== key) })
  }

  const toggleMember = (name: string, checked: boolean): void => {
    if (!editor) return
    updateEditor({ members: checked ? [...new Set([...editor.members, name])] : editor.members.filter((item) => item !== name) })
  }

  const addRipInterface = (): void => {
    if (!editor) return
    const row: RipInterfaceDraft = { key: `rip-if-${nextKey()}`, name: '', enable: true, mode: 'normal', advertiseDefault: false, metric: '10', authentication: '', bfd: '' }
    updateEditor({ ripInterfaces: [...editor.ripInterfaces, row] })
  }

  const updateRipInterface = (key: string, patch: Partial<RipInterfaceDraft>): void => {
    if (!editor) return
    updateEditor({ ripInterfaces: editor.ripInterfaces.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeRipInterface = (key: string): void => {
    if (!editor) return
    updateEditor({ ripInterfaces: editor.ripInterfaces.filter((row) => row.key !== key) })
  }

  const addRipExportRule = (): void => {
    if (!editor) return
    const row: RipExportRuleDraft = { key: `rip-export-${nextKey()}`, name: '', metric: '1' }
    updateEditor({ ripExportRules: [...editor.ripExportRules, row] })
  }

  const updateRipExportRule = (key: string, patch: Partial<RipExportRuleDraft>): void => {
    if (!editor) return
    updateEditor({ ripExportRules: editor.ripExportRules.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeRipExportRule = (key: string): void => {
    if (!editor) return
    updateEditor({ ripExportRules: editor.ripExportRules.filter((row) => row.key !== key) })
  }

  const addRipRedistProfile = (family: 'ipv4' | 'ipv6' = 'ipv4'): void => {
    if (!editor) return
    const row: RipRedistProfileDraft = { key: `${family === 'ipv6' ? 'rip-redist6' : 'rip-redist'}-${nextKey()}`, name: '', priority: '10', action: 'redist', types: '', interfaces: '', destinations: '', nexthops: '' }
    if (family === 'ipv6') updateEditor({ ripRedistProfilesIpv6: [...editor.ripRedistProfilesIpv6, row] })
    else updateEditor({ ripRedistProfiles: [...editor.ripRedistProfiles, row] })
  }

  const updateRipRedistProfile = (key: string, patch: Partial<RipRedistProfileDraft>): void => {
    if (!editor) return
    updateEditor({
      ripRedistProfiles: editor.ripRedistProfiles.map((row) => (row.key === key ? { ...row, ...patch } : row)),
      ripRedistProfilesIpv6: editor.ripRedistProfilesIpv6.map((row) => (row.key === key ? { ...row, ...patch } : row))
    })
  }

  const removeRipRedistProfile = (key: string): void => {
    if (!editor) return
    updateEditor({
      ripRedistProfiles: editor.ripRedistProfiles.filter((row) => row.key !== key),
      ripRedistProfilesIpv6: editor.ripRedistProfilesIpv6.filter((row) => row.key !== key)
    })
  }

  const addOspfArea = (): void => {
    if (!editor) return
    const row: OspfAreaDraft = { key: `ospf-area-${nextKey()}`, name: '', type: 'normal', acceptSummary: true, defaultRouteAdvertise: false, defaultRouteMetric: '10', interfaces: [] }
    updateEditor({ ospfAreas: [...editor.ospfAreas, row] })
  }

  const updateOspfArea = (key: string, patch: Partial<OspfAreaDraft>): void => {
    if (!editor) return
    updateEditor({ ospfAreas: editor.ospfAreas.map((area) => (area.key === key ? { ...area, ...patch } : area)) })
  }

  const removeOspfArea = (key: string): void => {
    if (!editor) return
    updateEditor({ ospfAreas: editor.ospfAreas.filter((area) => area.key !== key) })
  }

  const addOspfInterface = (areaKey: string): void => {
    if (!editor) return
    const row: OspfInterfaceDraft = { key: `ospf-if-${nextKey()}`, name: '', enable: true, passive: false, linkType: 'broadcast', metric: '10', priority: '1', helloInterval: '10', deadCounts: '4', authentication: '', bfd: '' }
    updateEditor({ ospfAreas: editor.ospfAreas.map((area) => (area.key === areaKey ? { ...area, interfaces: [...area.interfaces, row] } : area)) })
  }

  const updateOspfInterface = (areaKey: string, key: string, patch: Partial<OspfInterfaceDraft>): void => {
    if (!editor) return
    updateEditor({ ospfAreas: editor.ospfAreas.map((area) => (area.key === areaKey ? { ...area, interfaces: area.interfaces.map((row) => (row.key === key ? { ...row, ...patch } : row)) } : area)) })
  }

  const removeOspfInterface = (areaKey: string, key: string): void => {
    if (!editor) return
    updateEditor({ ospfAreas: editor.ospfAreas.map((area) => (area.key === areaKey ? { ...area, interfaces: area.interfaces.filter((row) => row.key !== key) } : area)) })
  }

  const addOspfv3Area = (): void => {
    if (!editor) return
    const row: Ospfv3AreaDraft = { key: `ospfv3-area-${nextKey()}`, name: '', type: 'normal', acceptSummary: true, defaultRouteAdvertise: false, defaultRouteMetric: '10', interfaces: [] }
    updateEditor({ ospfv3Areas: [...editor.ospfv3Areas, row] })
  }

  const updateOspfv3Area = (key: string, patch: Partial<Ospfv3AreaDraft>): void => {
    if (!editor) return
    updateEditor({ ospfv3Areas: editor.ospfv3Areas.map((area) => (area.key === key ? { ...area, ...patch } : area)) })
  }

  const removeOspfv3Area = (key: string): void => {
    if (!editor) return
    updateEditor({ ospfv3Areas: editor.ospfv3Areas.filter((area) => area.key !== key) })
  }

  const addOspfv3Interface = (areaKey: string): void => {
    if (!editor) return
    const row: Ospfv3InterfaceDraft = { key: `ospfv3-if-${nextKey()}`, name: '', enable: true, instanceId: '0', passive: false, linkType: 'broadcast', metric: '10', priority: '1', helloInterval: '10', deadCounts: '4', authentication: '', bfd: '' }
    updateEditor({ ospfv3Areas: editor.ospfv3Areas.map((area) => (area.key === areaKey ? { ...area, interfaces: [...area.interfaces, row] } : area)) })
  }

  const updateOspfv3Interface = (areaKey: string, key: string, patch: Partial<Ospfv3InterfaceDraft>): void => {
    if (!editor) return
    updateEditor({ ospfv3Areas: editor.ospfv3Areas.map((area) => (area.key === areaKey ? { ...area, interfaces: area.interfaces.map((row) => (row.key === key ? { ...row, ...patch } : row)) } : area)) })
  }

  const removeOspfv3Interface = (areaKey: string, key: string): void => {
    if (!editor) return
    updateEditor({ ospfv3Areas: editor.ospfv3Areas.map((area) => (area.key === areaKey ? { ...area, interfaces: area.interfaces.filter((row) => row.key !== key) } : area)) })
  }

  const addMulticastSsm = (): void => {
    if (!editor) return
    const row: MulticastSsmDraft = { key: `mcast-ssm-${nextKey()}`, name: '', groupAddress: '', included: true }
    updateEditor({ multicastSsm: [...editor.multicastSsm, row] })
  }

  const updateMulticastSsm = (key: string, patch: Partial<MulticastSsmDraft>): void => {
    if (!editor) return
    updateEditor({ multicastSsm: editor.multicastSsm.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeMulticastSsm = (key: string): void => {
    if (!editor) return
    updateEditor({ multicastSsm: editor.multicastSsm.filter((row) => row.key !== key) })
  }

  const addMulticastSpt = (): void => {
    if (!editor) return
    const row: MulticastSptDraft = { key: `mcast-spt-${nextKey()}`, name: '', threshold: '0' }
    updateEditor({ multicastSpt: [...editor.multicastSpt, row] })
  }

  const updateMulticastSpt = (key: string, patch: Partial<MulticastSptDraft>): void => {
    if (!editor) return
    updateEditor({ multicastSpt: editor.multicastSpt.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeMulticastSpt = (key: string): void => {
    if (!editor) return
    updateEditor({ multicastSpt: editor.multicastSpt.filter((row) => row.key !== key) })
  }

  const addMulticastExternalRp = (): void => {
    if (!editor) return
    const row: MulticastExternalRpDraft = { key: `mcast-ext-${nextKey()}`, name: '', groups: '', override: false }
    updateEditor({ multicastExternalRps: [...editor.multicastExternalRps, row] })
  }

  const updateMulticastExternalRp = (key: string, patch: Partial<MulticastExternalRpDraft>): void => {
    if (!editor) return
    updateEditor({ multicastExternalRps: editor.multicastExternalRps.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeMulticastExternalRp = (key: string): void => {
    if (!editor) return
    updateEditor({ multicastExternalRps: editor.multicastExternalRps.filter((row) => row.key !== key) })
  }

  const addBgpPeerGroup = (): void => {
    if (!editor) return
    const row: BgpPeerGroupDraft = { key: `bgp-group-${nextKey()}`, name: '', enable: true, type: 'ebgp', peers: [] }
    updateEditor({ bgpPeerGroups: [...editor.bgpPeerGroups, row] })
  }

  const updateBgpPeerGroup = (key: string, patch: Partial<BgpPeerGroupDraft>): void => {
    if (!editor) return
    updateEditor({ bgpPeerGroups: editor.bgpPeerGroups.map((group) => (group.key === key ? { ...group, ...patch } : group)) })
  }

  const removeBgpPeerGroup = (key: string): void => {
    if (!editor) return
    updateEditor({ bgpPeerGroups: editor.bgpPeerGroups.filter((group) => group.key !== key) })
  }

  const addBgpPeer = (groupKey: string): void => {
    if (!editor) return
    const row: BgpPeerDraft = { key: `bgp-peer-${nextKey()}`, name: '', enable: true, peerAs: '', addressFamily: 'ipv4', localInterface: '', localIp: '', peerIp: '', multihop: '0', authentication: '', bfd: '' }
    updateEditor({ bgpPeerGroups: editor.bgpPeerGroups.map((group) => (group.key === groupKey ? { ...group, peers: [...group.peers, row] } : group)) })
  }

  const updateBgpPeer = (groupKey: string, key: string, patch: Partial<BgpPeerDraft>): void => {
    if (!editor) return
    updateEditor({ bgpPeerGroups: editor.bgpPeerGroups.map((group) => (group.key === groupKey ? { ...group, peers: group.peers.map((peer) => (peer.key === key ? { ...peer, ...patch } : peer)) } : group)) })
  }

  const removeBgpPeer = (groupKey: string, key: string): void => {
    if (!editor) return
    updateEditor({ bgpPeerGroups: editor.bgpPeerGroups.map((group) => (group.key === groupKey ? { ...group, peers: group.peers.filter((peer) => peer.key !== key) } : group)) })
  }

  const addBgpRedistRule = (): void => {
    if (!editor) return
    const row: BgpRedistRuleDraft = { key: `bgp-redist-${nextKey()}`, name: '', addressFamily: 'ipv4', routeTable: 'unicast', enable: true, setOrigin: 'incomplete', setMed: '', setLocalPref: '', setAsPathLimit: '', setCommunity: '', setExtendedCommunity: '', metric: '' }
    updateEditor({ bgpRedistRules: [...editor.bgpRedistRules, row] })
  }

  const updateBgpRedistRule = (key: string, patch: Partial<BgpRedistRuleDraft>): void => {
    if (!editor) return
    updateEditor({ bgpRedistRules: editor.bgpRedistRules.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)) })
  }

  const removeBgpRedistRule = (key: string): void => {
    if (!editor) return
    updateEditor({ bgpRedistRules: editor.bgpRedistRules.filter((rule) => rule.key !== key) })
  }

  const addBgpAggregation = (): void => {
    if (!editor) return
    const row: BgpAggregationDraft = { key: `bgp-agg-${nextKey()}`, name: '', prefix: '', enable: true, summary: false, asSet: false, localPreference: '', med: '', weight: '', nexthop: '', origin: 'incomplete', asPathLimit: '' }
    updateEditor({ bgpAggregations: [...editor.bgpAggregations, row] })
  }

  const updateBgpAggregation = (key: string, patch: Partial<BgpAggregationDraft>): void => {
    if (!editor) return
    updateEditor({ bgpAggregations: editor.bgpAggregations.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)) })
  }

  const removeBgpAggregation = (key: string): void => {
    if (!editor) return
    updateEditor({ bgpAggregations: editor.bgpAggregations.filter((rule) => rule.key !== key) })
  }

  const addMulticastInterfaceGroup = (): void => {
    if (!editor) return
    const row: MulticastInterfaceGroupDraft = { key: `mcast-group-${nextKey()}`, name: '', description: '', interfaces: '', igmpEnabled: true, igmpVersion: '3', queryInterval: '125', maxQueryResponse: '10', lastMemberQuery: '1', immediateLeave: false, robustness: '2', pimEnabled: true, assertInterval: '177', helloInterval: '30', joinPruneInterval: '60', drPriority: '1', bsrBorder: false, asmRules: [], ssmRules: [] }
    updateEditor({ multicastInterfaceGroups: [...editor.multicastInterfaceGroups, row] })
  }

  const updateMulticastInterfaceGroup = (key: string, patch: Partial<MulticastInterfaceGroupDraft>): void => {
    if (!editor) return
    updateEditor({ multicastInterfaceGroups: editor.multicastInterfaceGroups.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const updateSelectedMcastGroup = (patch: Partial<MulticastInterfaceGroupDraft>): void => {
    if (!editor || !selectedMcastGroup) return
    updateMulticastInterfaceGroup(selectedMcastGroup.key, patch)
  }

  const addMcastAsmRule = (): void => {
    if (!selectedMcastGroup) return
    const row: MulticastAsmRuleDraft = { key: `mcast-asm-${nextKey()}`, name: '', groupAddress: '', included: true }
    updateMulticastInterfaceGroup(selectedMcastGroup.key, { asmRules: [...selectedMcastGroup.asmRules, row] })
  }

  const updateMcastAsmRule = (key: string, patch: Partial<MulticastAsmRuleDraft>): void => {
    if (!selectedMcastGroup) return
    updateMulticastInterfaceGroup(selectedMcastGroup.key, { asmRules: selectedMcastGroup.asmRules.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)) })
  }

  const removeMcastAsmRule = (key: string): void => {
    if (!selectedMcastGroup) return
    updateMulticastInterfaceGroup(selectedMcastGroup.key, { asmRules: selectedMcastGroup.asmRules.filter((rule) => rule.key !== key) })
  }

  const addMcastSsmRule = (): void => {
    if (!selectedMcastGroup) return
    const row: MulticastSsmGroupRuleDraft = { key: `mcast-ssm-${nextKey()}`, name: '', groupAddress: '', sourceAddress: '', included: true }
    updateMulticastInterfaceGroup(selectedMcastGroup.key, { ssmRules: [...selectedMcastGroup.ssmRules, row] })
  }

  const updateMcastSsmRule = (key: string, patch: Partial<MulticastSsmGroupRuleDraft>): void => {
    if (!selectedMcastGroup) return
    updateMulticastInterfaceGroup(selectedMcastGroup.key, { ssmRules: selectedMcastGroup.ssmRules.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)) })
  }

  const removeMcastSsmRule = (key: string): void => {
    if (!selectedMcastGroup) return
    updateMulticastInterfaceGroup(selectedMcastGroup.key, { ssmRules: selectedMcastGroup.ssmRules.filter((rule) => rule.key !== key) })
  }

  const removeMulticastInterfaceGroup = (key: string): void => {
    if (!editor) return
    updateEditor({ multicastInterfaceGroups: editor.multicastInterfaceGroups.filter((row) => row.key !== key) })
  }

  const addBgpImportRule = (): void => {
    if (!editor) return
    const row: BgpPolicyRuleDraft = { key: `bgp-import-${nextKey()}`, name: '', enable: true, usedBy: '', routeTable: 'unicast', nexthops: '', matchMed: '', action: 'allow', localPreference: '', med: '', weight: '' }
    updateEditor({ bgpImportRules: [...editor.bgpImportRules, row] })
  }

  const updateBgpImportRule = (key: string, patch: Partial<BgpPolicyRuleDraft>): void => {
    if (!editor) return
    updateEditor({ bgpImportRules: editor.bgpImportRules.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)) })
  }

  const removeBgpImportRule = (key: string): void => {
    if (!editor) return
    updateEditor({ bgpImportRules: editor.bgpImportRules.filter((rule) => rule.key !== key) })
  }

  const addBgpExportRule = (): void => {
    if (!editor) return
    const row: BgpPolicyRuleDraft = { key: `bgp-export-${nextKey()}`, name: '', enable: true, usedBy: '', routeTable: 'unicast', nexthops: '', matchMed: '', action: 'allow', localPreference: '', med: '', weight: '' }
    updateEditor({ bgpExportRules: [...editor.bgpExportRules, row] })
  }

  const updateBgpExportRule = (key: string, patch: Partial<BgpPolicyRuleDraft>): void => {
    if (!editor) return
    updateEditor({ bgpExportRules: editor.bgpExportRules.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)) })
  }

  const removeBgpExportRule = (key: string): void => {
    if (!editor) return
    updateEditor({ bgpExportRules: editor.bgpExportRules.filter((rule) => rule.key !== key) })
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    const validationError = validateVrEditorState({ ...editor, name }, isEnglish, { vrEntries: entries, routingInterfaceNames, interfaces })
    if (validationError) {
      setFormError(validationError)
      return
    }
    if (!editor.isNew && editor.entry) {
      const original = readVrEditorState(editor.entry, () => 'original')
      const changed = editor.ecmpEnabled !== original.ecmpEnabled ||
        (editor.ecmpEnabled && editor.ecmpMaxPath.trim() !== original.ecmpMaxPath)
      if (changed) {
        const proceed = await confirm({
          title: isEnglish ? 'ECMP Configuration Change' : 'ECMP 配置变更',
          message: isEnglish
            ? 'Enabling or disabling ECMP, or changing the maximum paths, requires a virtual router restart and may affect existing sessions. Continue?'
            : '启用/禁用 ECMP 或修改最大路径数需要重启虚拟路由器，现有会话可能受影响。是否继续？',
          confirmLabel: isEnglish ? 'Continue' : '继续'
        })
        if (!proceed) return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyVrEditor({ ...editor, name })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: VR_BASE, element: serializeElement(entry) }
            : { action: 'edit', xpath: `${VR_BASE}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `Virtual router “${name}” created (not yet committed).` : `已创建虚拟路由器“${name}”（尚未提交）。`
          : isEnglish ? `Virtual router “${name}” saved (not yet committed).` : `已保存虚拟路由器“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedEntries.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Virtual Router' : '删除虚拟路由器',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete virtual router “${selectedEntries[0].attributes.name ?? ''}”?` : `确定删除虚拟路由器“${selectedEntries[0].attributes.name ?? ''}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected virtual routers?` : `确定删除选中的 ${selectedEntries.length} 个虚拟路由器吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${VR_BASE}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} virtual router(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个虚拟路由器（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || selectedEntries.length === 0 },
    { key: 'export', label: 'PDF/CSV', icon: <Layers size={14} />, onClick: exportCsv }
  ]

  const dialog = editor ? (
    <CwDialog
      title={editor.isNew ? (isEnglish ? 'Add Virtual Router' : '新建虚拟路由器') : (isEnglish ? `Edit Virtual Router — ${editor.name}` : `编辑虚拟路由器 — ${editor.name}`)}
      isEnglish={isEnglish}
      onCancel={closeEditor}
      onConfirm={() => void save()}
      confirmDisabled={saving}
      confirmLabel={isEnglish ? 'Save Virtual Router' : '保存虚拟路由器'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      width={1240}
      className="cwui-vr-detail-dialog"
    >
      <div className="cwui-vr-dialog">
          <div className="cwui-vtabs cwui-vr-detail-tabs">
            <div className="cwui-vtab-list" role="tablist" aria-label={isEnglish ? 'Virtual Router settings' : '虚拟路由器设置'}>
              {VR_DETAIL_TABS.map((tab) => (
                <button key={tab.key} type="button" role="tab" aria-selected={detailTab === tab.key} className={`cwui-vtab ${detailTab === tab.key ? 'is-active' : ''}`} onClick={() => selectDetailTab(tab.key)}>{isEnglish ? tab.en : tab.zh}</button>
              ))}
            </div>
            <div className="cwui-vtab-content">
              <div className="cwui-dialog-tabs cwui-vr-subtabs" role="tablist" aria-label={isEnglish ? 'Virtual Router detail tabs' : '虚拟路由器详细页签'}>
                {activeSubtabs.map((tab) => (
                  <button key={tab.key} type="button" role="tab" aria-selected={detailSubTab === tab.key} className={`cwui-dialog-tab ${detailSubTab === tab.key ? 'is-active' : ''}`} onClick={() => selectSubTab(tab.key)}>{isEnglish ? tab.en : tab.zh}</button>
                ))}
              </div>
              {detailTab === 'router' ? (
                <>
                {detailSubTab === 'general' ? (
                  <>
        <CwFormRow label={isEnglish ? 'Name' : '名称'}>
          <input id="cw-vr-name" className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
        </CwFormRow>
        <fieldset className="cwui-fieldset">
          <legend>{isEnglish ? 'Routing Interfaces' : '路由接口成员'}</legend>
          <div className="cwui-check-grid">
            {routingInterfaces.map((item, index) => (
              <label className="cwui-check" key={item.name}>
                <input id={`cw-vr-member-${index}`} type="checkbox" checked={editor.members.includes(item.name)} onChange={(event) => toggleMember(item.name, event.target.checked)} />
                <span>{item.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
                  </>
                ) : null}
                {detailSubTab === 'ecmp' ? (
                  <>
        <fieldset className="cwui-fieldset">
          <legend>ECMP</legend>
          <CwFormRow label={isEnglish ? 'Enable' : '启用'}>
            <div className="cwui-check-row">
              <label className="cwui-check"><input id="cw-vr-ecmp-enable" type="checkbox" checked={editor.ecmpEnabled} onChange={(event) => updateEditor({ ecmpEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable ECMP' : '启用 ECMP'}</span></label>
              <label className="cwui-check"><input id="cw-vr-ecmp-symmetric" type="checkbox" checked={editor.ecmpSymmetricReturn} onChange={(event) => updateEditor({ ecmpSymmetricReturn: event.target.checked })} /><span>{isEnglish ? 'Symmetric Return' : '对称返回'}</span></label>
              <label className="cwui-check"><input id="cw-vr-ecmp-strict" type="checkbox" checked={editor.ecmpStrictSourcePath} onChange={(event) => updateEditor({ ecmpStrictSourcePath: event.target.checked })} /><span>{isEnglish ? 'Strict Source Path' : '严格源路径'}</span></label>
            </div>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Maximum Paths' : '最大路径数'}>
            <select id="cw-vr-ecmp-maxpath" className="cwui-select" value={editor.ecmpMaxPath} onChange={(event) => updateEditor({ ecmpMaxPath: event.target.value })}>
              <option value="2">2</option>
              <option value="3">3</option>
              <option value="4">4</option>
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Load Balancing Method' : '负载均衡算法'}>
            <select id="cw-vr-ecmp-algorithm" className="cwui-select" value={editor.ecmpAlgorithm} onChange={(event) => updateEditor({ ecmpAlgorithm: event.target.value as VrEditorState['ecmpAlgorithm'] })}>
              {ECMP_ALGORITHMS.map((item) => <option key={item.id} value={item.id}>{isEnglish ? item.labelEn : item.label}</option>)}
            </select>
          </CwFormRow>
          {editor.ecmpAlgorithm === 'ip-hash' ? (
            <>
              <CwFormRow label="">
                <div className="cwui-check-row">
                  <label className="cwui-check"><input id="cw-vr-ecmp-srconly" type="checkbox" checked={editor.ecmpHashSrcOnly} onChange={(event) => updateEditor({ ecmpHashSrcOnly: event.target.checked })} /><span>{isEnglish ? 'Use Source Address Only' : '仅使用源地址'}</span></label>
                  <label className="cwui-check"><input id="cw-vr-ecmp-useport" type="checkbox" checked={editor.ecmpHashUsePort} onChange={(event) => updateEditor({ ecmpHashUsePort: event.target.checked })} /><span>{isEnglish ? 'Use Source/Destination Ports' : '使用源/目的端口'}</span></label>
                </div>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Hash Seed' : '哈希种子'}>
                <input id="cw-vr-ecmp-seed" className="cwui-input" value={editor.ecmpHashSeed} spellCheck={false} placeholder="0" onChange={(event) => updateEditor({ ecmpHashSeed: event.target.value })} />
              </CwFormRow>
            </>
          ) : null}
          {editor.ecmpAlgorithm === 'weighted-round-robin' ? (
            <CwFormRow label={isEnglish ? 'Interface Weights' : '接口权重'}>
              <div className="cwui-vr-weights">
                {editor.ecmpWeights.map((row, index) => (
                  <div className="cwui-check-row" key={row.key}>
                    <select id={`cw-vr-weight-iface-${index}`} className="cwui-select" value={row.iface} onChange={(event) => updateWeight(row.key, { iface: event.target.value })}>
                      <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
                      {Array.from(new Set([...editor.members, row.iface].filter(Boolean))).map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                    <input id={`cw-vr-weight-value-${index}`} className="cwui-input" value={row.weight} spellCheck={false} placeholder="100" onChange={(event) => updateWeight(row.key, { weight: event.target.value })} />
                    <button type="button" className="cwui-btn" onClick={() => removeWeight(row.key)}>{isEnglish ? 'Remove' : '移除'}</button>
                  </div>
                ))}
                <div><button type="button" className="cwui-btn" onClick={addWeight} disabled={editor.members.length === 0}>{isEnglish ? 'Add Interface Weight' : '添加接口权重'}</button></div>
              </div>
            </CwFormRow>
          ) : null}
        </fieldset>
                  </>
                ) : null}
                {detailSubTab === 'general' ? (
                  <>
        <fieldset className="cwui-fieldset">
          <legend>{isEnglish ? 'Administrative Distances' : '管理距离'}</legend>
          <div className="cwui-check-grid">
            {ADMIN_DIST_FIELDS.map((field) => (
              <CwFormRow key={field.key} label={isEnglish ? field.labelEn : field.label}>
                <input id={`cw-vr-admin-${field.key}`} className="cwui-input" value={editor.adminDists[field.key] ?? field.fallback} spellCheck={false} onChange={(event) => updateEditor({ adminDists: { ...editor.adminDists, [field.key]: event.target.value } })} />
              </CwFormRow>
            ))}
          </div>
        </fieldset>
                  </>
                ) : null}
                </>
              ) : null}
              {detailTab === 'static' ? (
                <>
        <div className="cwui-section-title">
          {isEnglish ? 'Static Routes' : '静态路由'}
          <button type="button" className="cwui-btn" onClick={() => addRoute(staticFamily)}>{isEnglish ? 'Add Route' : '添加路由'}</button>
        </div>
        {activeStaticRoutes.length === 0 ? (
          <div className="cwui-acl-help">{isEnglish ? 'No static routes.' : '尚未配置静态路由。'}</div>
        ) : (
          <div className="cwui-auth-grid-wrap">
            <table className="cwui-auth-grid cwui-vr-route-grid">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Name' : '名称'}</th>
                  <th>{isEnglish ? 'Destination' : '目标'}</th>
                  <th>{isEnglish ? 'Next Hop' : '下一跳'}</th>
                  <th>{isEnglish ? 'Next Hop IP' : '下一跳地址'}</th>
                  <th>{isEnglish ? 'Interface' : '接口'}</th>
                  <th>{isEnglish ? 'Metric' : '度量值'}</th>
                  <th>{isEnglish ? 'Admin Dist' : '管理距离'}</th>
                  <th>{isEnglish ? 'Route Table' : '路由表'}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {activeStaticRoutes.map((route, index) => (
                  <tr key={route.key}>
                    <td><input id={`cw-vr-route-name-${index}`} className="cwui-input" value={route.name} spellCheck={false} onChange={(event) => updateRoute(route.key, { name: event.target.value })} /></td>
                    <td><input id={`cw-vr-route-destination-${index}`} className="cwui-input" value={route.destination} spellCheck={false} onChange={(event) => updateRoute(route.key, { destination: event.target.value })} /></td>
                    <td>
                      <select id={`cw-vr-route-nexthop-${index}`} className="cwui-select" value={route.nextHop} onChange={(event) => updateRoute(route.key, { nextHop: event.target.value as StaticRouteDraft['nextHop'] })}>
                        {NEXT_HOP_OPTIONS.map((item) => <option key={item.id} value={item.id}>{isEnglish ? item.labelEn : item.label}</option>)}
                      </select>
                    </td>
                    <td><input id={`cw-vr-route-nexthopip-${index}`} className="cwui-input" value={route.nextHopIp} disabled={route.nextHop !== 'ip'} spellCheck={false} onChange={(event) => updateRoute(route.key, { nextHopIp: event.target.value })} /></td>
                    <td>
                      <select id={`cw-vr-route-iface-${index}`} className="cwui-select" value={route.iface} onChange={(event) => updateRoute(route.key, { iface: event.target.value })}>
                        <option value="">{isEnglish ? 'None' : '无'}</option>
                        {Array.from(new Set([...routingInterfaceNames, ...(route.iface ? [route.iface] : [])])).map((name) => <option key={name} value={name}>{name}</option>)}
                      </select>
                    </td>
                    <td><input id={`cw-vr-route-metric-${index}`} className="cwui-input" value={route.metric} spellCheck={false} onChange={(event) => updateRoute(route.key, { metric: event.target.value })} /></td>
                    <td><input id={`cw-vr-route-admin-${index}`} className="cwui-input" value={route.adminDist} spellCheck={false} onChange={(event) => updateRoute(route.key, { adminDist: event.target.value })} /></td>
                    <td>
                      <select id={`cw-vr-route-table-${index}`} className="cwui-select" value={route.routeTable} onChange={(event) => updateRoute(route.key, { routeTable: event.target.value as StaticRouteDraft['routeTable'] })}>
                        {ROUTE_TABLE_OPTIONS.map((item) => <option key={item.id} value={item.id}>{isEnglish ? item.labelEn : item.label}</option>)}
                      </select>
                    </td>
                    <td><button type="button" className="cwui-btn" onClick={() => removeRoute(route.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <fieldset className="cwui-fieldset">
          <legend>{isEnglish ? 'Static Route Path Monitoring' : '静态路由路径监控'}</legend>
          {editor.routes.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'Add a static route before configuring path monitoring.' : '请先添加静态路由，再配置路径监控。'}</div> : (
            <>
              <CwFormRow label={isEnglish ? 'Static Route' : '静态路由'}>
                <select id="cw-vr-pm-route" className="cwui-select" value={pmRouteKey} onChange={(event) => setPmRouteKey(event.target.value)}>
                  <option value="">{isEnglish ? 'Select a route...' : '请选择路由...'}</option>
                  {activeStaticRoutes.map((route) => <option key={route.key} value={route.key}>{route.name || route.destination || route.key}</option>)}
                </select>
              </CwFormRow>
              {pmRoute ? (
                <>
                  <CwFormRow label={isEnglish ? 'Enable Path Monitoring' : '启用路径监控'}>
                    <label className="cwui-check"><input id="cw-vr-pm-enable" type="checkbox" checked={pmRoute.pathMonitorEnabled} onChange={(event) => updatePmRoute({ pathMonitorEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable Path Monitoring' : '启用路径监控'}</span></label>
                  </CwFormRow>
                  <CwFormRow label={isEnglish ? 'Failure Condition' : '失败条件'}>
                    <select id="cw-vr-pm-failure" className="cwui-select" value={pmRoute.pathMonitorFailureCondition} onChange={(event) => updatePmRoute({ pathMonitorFailureCondition: event.target.value === 'all' ? 'all' : 'any' })}>
                      <option value="any">{isEnglish ? 'Any' : '任意'}</option>
                      <option value="all">{isEnglish ? 'All' : '全部'}</option>
                    </select>
                  </CwFormRow>
                  <CwFormRow label={isEnglish ? 'Hold Time (minutes)' : '保持时间（分钟）'}>
                    <input id="cw-vr-pm-hold" className="cwui-input" value={pmRoute.pathMonitorHoldTime} spellCheck={false} onChange={(event) => updatePmRoute({ pathMonitorHoldTime: event.target.value })} />
                  </CwFormRow>
                  <div className="cwui-section-title">
                    {isEnglish ? 'Monitor Destinations' : '监控目标'}
                    <button type="button" className="cwui-btn" onClick={addPathMonitorDestination}>{isEnglish ? 'Add Monitor Destination' : '添加监控目标'}</button>
                  </div>
                  {pmRoute.monitorDestinations.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No monitor destinations configured.' : '尚未配置监控目标。'}</div> : (
                    <div className="cwui-auth-grid-wrap">
                      <table className="cwui-auth-grid cwui-vr-rip-grid">
                        <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>{isEnglish ? 'Source' : '源地址'}</th><th>{isEnglish ? 'Destination' : '目标地址'}</th><th>{isEnglish ? 'Interval' : '间隔'}</th><th>{isEnglish ? 'Count' : '次数'}</th><th /></tr></thead>
                        <tbody>
                          {pmRoute.monitorDestinations.map((row, index) => (
                            <tr key={row.key}>
                              <td><input id={`cw-vr-pm-name-${index}`} className="cwui-input" value={row.name} spellCheck={false} onChange={(event) => updatePathMonitorDestination(row.key, { name: event.target.value })} /></td>
                              <td><input id={`cw-vr-pm-enabled-${index}`} type="checkbox" checked={row.enable} onChange={(event) => updatePathMonitorDestination(row.key, { enable: event.target.checked })} /></td>
                              <td><input id={`cw-vr-pm-source-${index}`} className="cwui-input" value={row.source} spellCheck={false} placeholder="198.51.100.1" onChange={(event) => updatePathMonitorDestination(row.key, { source: event.target.value })} /></td>
                              <td><input id={`cw-vr-pm-destination-${index}`} className="cwui-input" value={row.destination} spellCheck={false} placeholder="203.0.113.1" onChange={(event) => updatePathMonitorDestination(row.key, { destination: event.target.value })} /></td>
                              <td><input id={`cw-vr-pm-interval-${index}`} className="cwui-input" value={row.interval} spellCheck={false} onChange={(event) => updatePathMonitorDestination(row.key, { interval: event.target.value })} /></td>
                              <td><input id={`cw-vr-pm-count-${index}`} className="cwui-input" value={row.count} spellCheck={false} onChange={(event) => updatePathMonitorDestination(row.key, { count: event.target.value })} /></td>
                              <td><button type="button" className="cwui-btn" onClick={() => removePathMonitorDestination(row.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              ) : null}
            </>
          )}
        </fieldset>
                </>
              ) : null}
              {detailTab === 'redist' ? (
                <>
        <fieldset className="cwui-fieldset">
          <legend>{isEnglish ? 'Redistribution Profiles' : '重分发配置文件'}</legend>
          <div className="cwui-section-title">
            {isEnglish ? 'Redistribution Profiles' : '重分发配置文件'}
            <button type="button" className="cwui-btn" onClick={() => addRipRedistProfile(redistFamily)}>{isEnglish ? 'Add Redistribution Profile' : '添加重分发配置文件'}</button>
          </div>
          {activeRedistProfiles.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No redistribution profiles configured.' : '尚未配置重分发配置文件。'}</div> : (
            <div className="cwui-auth-grid-wrap">
              <table className="cwui-auth-grid cwui-vr-rip-grid">
                <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Priority' : '优先级'}</th><th>{isEnglish ? 'Action' : '动作'}</th><th>{isEnglish ? 'Source Types' : '源类型'}</th><th>{isEnglish ? 'Interfaces' : '接口'}</th><th>{isEnglish ? 'Destinations' : '目标'}</th><th>{isEnglish ? 'Next Hops' : '下一跳'}</th><th /></tr></thead>
                <tbody>
                  {activeRedistProfiles.map((row, index) => (
                    <tr key={row.key}>
                      <td><input id={`cw-vr-redist-name-${index}`} className="cwui-input" value={row.name} spellCheck={false} onChange={(event) => updateRipRedistProfile(row.key, { name: event.target.value })} /></td>
                      <td><input id={`cw-vr-redist-priority-${index}`} className="cwui-input" value={row.priority} spellCheck={false} onChange={(event) => updateRipRedistProfile(row.key, { priority: event.target.value })} /></td>
                      <td><select id={`cw-vr-redist-action-${index}`} className="cwui-select" value={row.action} onChange={(event) => updateRipRedistProfile(row.key, { action: event.target.value === 'no-redist' ? 'no-redist' : 'redist' })}>
                        <option value="redist">{isEnglish ? 'Redistribute' : '重分发'}</option>
                        <option value="no-redist">{isEnglish ? 'Do Not Redistribute' : '不重分发'}</option>
                      </select></td>
                      <td><input id={`cw-vr-redist-types-${index}`} className="cwui-input" value={row.types} spellCheck={false} onChange={(event) => updateRipRedistProfile(row.key, { types: event.target.value })} /></td>
                      <td><input id={`cw-vr-redist-interfaces-${index}`} className="cwui-input" value={row.interfaces} spellCheck={false} onChange={(event) => updateRipRedistProfile(row.key, { interfaces: event.target.value })} /></td>
                      <td><input id={`cw-vr-redist-destinations-${index}`} className="cwui-input" value={row.destinations} spellCheck={false} onChange={(event) => updateRipRedistProfile(row.key, { destinations: event.target.value })} /></td>
                      <td><input id={`cw-vr-redist-nexthops-${index}`} className="cwui-input" value={row.nexthops} spellCheck={false} onChange={(event) => updateRipRedistProfile(row.key, { nexthops: event.target.value })} /></td>
                      <td><button type="button" className="cwui-btn" onClick={() => removeRipRedistProfile(row.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </fieldset>
                </>
              ) : null}
              {detailTab === 'rip' ? (
                <>
        <fieldset className="cwui-fieldset">
          <legend>RIP</legend>
          {detailSubTab === 'interfaces' ? (
            <>
              <div className="cwui-check-grid">
            <CwFormRow label={isEnglish ? 'Enable RIP' : '启用 RIP'}>
              <label className="cwui-check"><input id="cw-vr-rip-enable" type="checkbox" checked={editor.ripEnabled} onChange={(event) => updateEditor({ ripEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable RIP' : '启用 RIP'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Reject Default Route' : '拒绝默认路由'}>
              <label className="cwui-check"><input id="cw-vr-rip-reject" type="checkbox" checked={editor.ripRejectDefault} onChange={(event) => updateEditor({ ripRejectDefault: event.target.checked })} /><span>{isEnglish ? 'Reject Default Route' : '拒绝默认路由'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Allow Redistribute Default Route' : '允许重分发默认路由'}>
              <label className="cwui-check"><input id="cw-vr-rip-allow" type="checkbox" checked={editor.ripAllowRedistDefault} onChange={(event) => updateEditor({ ripAllowRedistDefault: event.target.checked })} /><span>{isEnglish ? 'Allow Redistribute Default Route' : '允许重分发默认路由'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Global BFD Profile' : '全局 BFD 配置文件'}>
              <input id="cw-vr-rip-globalbfd" className="cwui-input" value={editor.ripGlobalBfd} spellCheck={false} onChange={(event) => updateEditor({ ripGlobalBfd: event.target.value })} />
            </CwFormRow>
              </div>
          <div className="cwui-section-title">
            {isEnglish ? 'RIP Interfaces' : 'RIP 接口'}
            <button type="button" className="cwui-btn" onClick={addRipInterface}>{isEnglish ? 'Add RIP Interface' : '添加 RIP 接口'}</button>
          </div>
          {editor.ripInterfaces.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No RIP interfaces configured.' : '尚未配置 RIP 接口。'}</div> : (
            <div className="cwui-auth-grid-wrap">
              <table className="cwui-auth-grid cwui-vr-rip-grid">
                <thead><tr><th>{isEnglish ? 'Interface' : '接口'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>{isEnglish ? 'Mode' : '模式'}</th><th>{isEnglish ? 'Advertise Default' : '发布默认路由'}</th><th>{isEnglish ? 'Metric' : '度量值'}</th><th>{isEnglish ? 'Auth Profile' : '认证配置文件'}</th><th>BFD</th><th /></tr></thead>
                <tbody>
                  {editor.ripInterfaces.map((row, index) => (
                    <tr key={row.key}>
                      <td><select id={`cw-vr-rip-if-name-${index}`} className="cwui-select" value={row.name} onChange={(event) => updateRipInterface(row.key, { name: event.target.value })}>
                        <option value="" />
                        {[...new Set([...routingInterfaceNames, row.name].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                      </select></td>
                      <td><input id={`cw-vr-rip-if-enable-${index}`} type="checkbox" checked={row.enable} onChange={(event) => updateRipInterface(row.key, { enable: event.target.checked })} /></td>
                      <td><select id={`cw-vr-rip-if-mode-${index}`} className="cwui-select" value={row.mode} onChange={(event) => updateRipInterface(row.key, { mode: event.target.value as RipInterfaceDraft['mode'] })}>
                        <option value="normal">{isEnglish ? 'Normal' : '正常'}</option>
                        <option value="passive">{isEnglish ? 'Passive' : '被动'}</option>
                        <option value="send-only">{isEnglish ? 'Send Only' : '仅发送'}</option>
                      </select></td>
                      <td><input id={`cw-vr-rip-if-advertise-${index}`} type="checkbox" checked={row.advertiseDefault} onChange={(event) => updateRipInterface(row.key, { advertiseDefault: event.target.checked })} /></td>
                      <td><input id={`cw-vr-rip-if-metric-${index}`} className="cwui-input" value={row.metric} disabled={!row.advertiseDefault} spellCheck={false} onChange={(event) => updateRipInterface(row.key, { metric: event.target.value })} /></td>
                      <td><input id={`cw-vr-rip-if-auth-${index}`} className="cwui-input" value={row.authentication} spellCheck={false} onChange={(event) => updateRipInterface(row.key, { authentication: event.target.value })} /></td>
                      <td><input id={`cw-vr-rip-if-bfd-${index}`} className="cwui-input" value={row.bfd} spellCheck={false} onChange={(event) => updateRipInterface(row.key, { bfd: event.target.value })} /></td>
                      <td><button type="button" className="cwui-btn" onClick={() => removeRipInterface(row.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
            </>
          ) : null}
          {detailSubTab === 'timers' ? (
            <div className="cwui-check-grid">
            <CwFormRow label={isEnglish ? 'Interval Seconds' : '间隔秒数'}>
              <input id="cw-vr-rip-interval" className="cwui-input" value={editor.ripInterval} spellCheck={false} onChange={(event) => updateEditor({ ripInterval: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Update Intervals' : '更新间隔数'}>
              <input id="cw-vr-rip-update" className="cwui-input" value={editor.ripUpdate} spellCheck={false} onChange={(event) => updateEditor({ ripUpdate: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Expire Intervals' : '过期间隔数'}>
              <input id="cw-vr-rip-expire" className="cwui-input" value={editor.ripExpire} spellCheck={false} onChange={(event) => updateEditor({ ripExpire: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Delete Intervals' : '删除间隔数'}>
              <input id="cw-vr-rip-delete" className="cwui-input" value={editor.ripDelete} spellCheck={false} onChange={(event) => updateEditor({ ripDelete: event.target.value })} />
            </CwFormRow>
            </div>
          ) : null}
          {detailSubTab === 'auth' ? (<div className="cwui-acl-help">{isEnglish ? 'RIP authentication profiles are not modeled in this console; interface authentication fields remain editable under Interfaces.' : '当前控制台尚未建模 RIP 认证配置表；接口的认证配置字段仍可在“接口”页签中编辑。'}</div>) : null}
          {detailSubTab === 'export' ? (
            <>
          <div className="cwui-section-title">
            {isEnglish ? 'RIP Export Rules' : 'RIP 导出规则'}
            <button type="button" className="cwui-btn" onClick={addRipExportRule}>{isEnglish ? 'Add Export Rule' : '添加导出规则'}</button>
          </div>
          {allRedistProfiles.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'Add a redistribution profile before creating RIP export rules.' : '请先添加重分发配置文件，再创建 RIP 导出规则。'}</div> : editor.ripExportRules.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No RIP export rules configured.' : '尚未配置 RIP 导出规则。'}</div> : (
            <div className="cwui-auth-grid-wrap">
              <table className="cwui-auth-grid cwui-vr-rip-export-grid">
                <thead><tr><th>{isEnglish ? 'Redistribution Profile' : '重分发配置文件'}</th><th>{isEnglish ? 'Metric' : '度量值'}</th><th /></tr></thead>
                <tbody>
                  {editor.ripExportRules.map((row, index) => (
                    <tr key={row.key}>
                      <td><select id={`cw-vr-rip-export-name-${index}`} className="cwui-select" value={row.name} onChange={(event) => updateRipExportRule(row.key, { name: event.target.value })}>
                        <option value="" />
                        {[...new Set([...allRedistProfiles.map((profile) => profile.name), row.name].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                      </select></td>
                      <td><input id={`cw-vr-rip-export-metric-${index}`} className="cwui-input" value={row.metric} spellCheck={false} onChange={(event) => updateRipExportRule(row.key, { metric: event.target.value })} /></td>
                      <td><button type="button" className="cwui-btn" onClick={() => removeRipExportRule(row.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
            </>
          ) : null}
        </fieldset>
                </>
              ) : null}
              {detailTab === 'ospf' ? (
                <>
        <fieldset className="cwui-fieldset">
          <legend>OSPF</legend>
          {detailSubTab === 'areas' ? (
            <>
          <div className="cwui-section-title">
            {isEnglish ? 'OSPF Areas' : 'OSPF 区域'}
            <button type="button" className="cwui-btn" onClick={addOspfArea}>{isEnglish ? 'Add OSPF Area' : '添加 OSPF 区域'}</button>
          </div>
              <div className="cwui-check-grid">
            <CwFormRow label={isEnglish ? 'Enable OSPF' : '启用 OSPF'}>
              <label className="cwui-check"><input id="cw-vr-ospf-enable" type="checkbox" checked={editor.ospfEnabled} onChange={(event) => updateEditor({ ospfEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable OSPF' : '启用 OSPF'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Reject Default Route' : '拒绝默认路由'}>
              <label className="cwui-check"><input id="cw-vr-ospf-reject" type="checkbox" checked={editor.ospfRejectDefault} onChange={(event) => updateEditor({ ospfRejectDefault: event.target.checked })} /><span>{isEnglish ? 'Reject Default Route' : '拒绝默认路由'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Allow Redistribute Default Route' : '允许重分发默认路由'}>
              <label className="cwui-check"><input id="cw-vr-ospf-allow" type="checkbox" checked={editor.ospfAllowRedistDefault} onChange={(event) => updateEditor({ ospfAllowRedistDefault: event.target.checked })} /><span>{isEnglish ? 'Allow Redistribute Default Route' : '允许重分发默认路由'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Router ID' : '路由器 ID'}>
              <input id="cw-vr-ospf-routerid" className="cwui-input" value={editor.ospfRouterId} spellCheck={false} onChange={(event) => updateEditor({ ospfRouterId: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Global BFD Profile' : '全局 BFD 配置文件'}>
              <input id="cw-vr-ospf-globalbfd" className="cwui-input" value={editor.ospfGlobalBfd} spellCheck={false} onChange={(event) => updateEditor({ ospfGlobalBfd: event.target.value })} />
            </CwFormRow>
              </div>
          {editor.ospfAreas.map((area, areaIndex) => (
            <fieldset className="cwui-fieldset" key={area.key}>
              <legend>{isEnglish ? `Area ${areaIndex + 1}` : `区域 ${areaIndex + 1}`}</legend>
              <div className="cwui-check-grid">
                <CwFormRow label={isEnglish ? 'Area ID' : '区域 ID'}>
                  <input id={`cw-vr-ospf-area-id-${areaIndex}`} className="cwui-input" value={area.name} spellCheck={false} placeholder="0.0.0.0" onChange={(event) => updateOspfArea(area.key, { name: event.target.value })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Area Type' : '区域类型'}>
                  <select id={`cw-vr-ospf-area-type-${areaIndex}`} className="cwui-select" value={area.type} onChange={(event) => updateOspfArea(area.key, { type: event.target.value as OspfAreaDraft['type'] })}>
                    <option value="normal">{isEnglish ? 'Normal' : '正常'}</option>
                    <option value="stub">Stub</option>
                    <option value="nssa">NSSA</option>
                  </select>
                </CwFormRow>
                {area.type !== 'normal' ? (
                  <>
                    <CwFormRow label={isEnglish ? 'Accept Summary' : '接受摘要'}>
                      <label className="cwui-check"><input id={`cw-vr-ospf-area-accept-${areaIndex}`} type="checkbox" checked={area.acceptSummary} onChange={(event) => updateOspfArea(area.key, { acceptSummary: event.target.checked })} /><span>{isEnglish ? 'Accept Summary' : '接受摘要'}</span></label>
                    </CwFormRow>
                    <CwFormRow label={isEnglish ? 'Advertise Default Route' : '发布默认路由'}>
                      <label className="cwui-check"><input id={`cw-vr-ospf-area-advertise-${areaIndex}`} type="checkbox" checked={area.defaultRouteAdvertise} onChange={(event) => updateOspfArea(area.key, { defaultRouteAdvertise: event.target.checked })} /><span>{isEnglish ? 'Advertise Default Route' : '发布默认路由'}</span></label>
                    </CwFormRow>
                    {area.defaultRouteAdvertise ? (
                      <CwFormRow label={isEnglish ? 'Default Route Metric' : '默认路由度量值'}>
                        <input id={`cw-vr-ospf-area-metric-${areaIndex}`} className="cwui-input" value={area.defaultRouteMetric} spellCheck={false} onChange={(event) => updateOspfArea(area.key, { defaultRouteMetric: event.target.value })} />
                      </CwFormRow>
                    ) : null}
                  </>
                ) : null}
              </div>
              <div className="cwui-section-title">
                {isEnglish ? 'Area Interfaces' : '区域接口'}
                <button type="button" className="cwui-btn" onClick={() => addOspfInterface(area.key)}>{isEnglish ? 'Add OSPF Interface' : '添加 OSPF 接口'}</button>
                <button type="button" className="cwui-btn" onClick={() => removeOspfArea(area.key)}>{isEnglish ? 'Remove Area' : '移除区域'}</button>
              </div>
              {area.interfaces.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No interfaces in this area.' : '此区域尚未配置接口。'}</div> : (
                <div className="cwui-auth-grid-wrap">
                  <table className="cwui-auth-grid cwui-vr-rip-grid">
                    <thead><tr><th>{isEnglish ? 'Interface' : '接口'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>{isEnglish ? 'Passive' : '被动'}</th><th>{isEnglish ? 'Link Type' : '链路类型'}</th><th>{isEnglish ? 'Metric' : '度量值'}</th><th>{isEnglish ? 'Priority' : '优先级'}</th><th>Hello</th><th>{isEnglish ? 'Dead Counts' : '失效计数'}</th><th>{isEnglish ? 'Auth Profile' : '认证配置文件'}</th><th>BFD</th><th /></tr></thead>
                    <tbody>
                      {area.interfaces.map((row, rowIndex) => (
                        <tr key={row.key}>
                          <td><select id={`cw-vr-ospf-if-name-${areaIndex}-${rowIndex}`} className="cwui-select" value={row.name} onChange={(event) => updateOspfInterface(area.key, row.key, { name: event.target.value })}>
                            <option value="" />
                            {[...new Set([...routingInterfaceNames, row.name].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                          </select></td>
                          <td><input id={`cw-vr-ospf-if-enable-${areaIndex}-${rowIndex}`} type="checkbox" checked={row.enable} onChange={(event) => updateOspfInterface(area.key, row.key, { enable: event.target.checked })} /></td>
                          <td><input id={`cw-vr-ospf-if-passive-${areaIndex}-${rowIndex}`} type="checkbox" checked={row.passive} onChange={(event) => updateOspfInterface(area.key, row.key, { passive: event.target.checked })} /></td>
                          <td><select id={`cw-vr-ospf-if-linktype-${areaIndex}-${rowIndex}`} className="cwui-select" value={row.linkType} onChange={(event) => updateOspfInterface(area.key, row.key, { linkType: event.target.value as OspfInterfaceDraft['linkType'] })}>
                            <option value="broadcast">Broadcast</option><option value="p2p">P2P</option><option value="p2mp">P2MP</option>
                          </select></td>
                          <td><input id={`cw-vr-ospf-if-metric-${areaIndex}-${rowIndex}`} className="cwui-input" value={row.metric} spellCheck={false} onChange={(event) => updateOspfInterface(area.key, row.key, { metric: event.target.value })} /></td>
                          <td><input id={`cw-vr-ospf-if-priority-${areaIndex}-${rowIndex}`} className="cwui-input" value={row.priority} spellCheck={false} onChange={(event) => updateOspfInterface(area.key, row.key, { priority: event.target.value })} /></td>
                          <td><input id={`cw-vr-ospf-if-hello-${areaIndex}-${rowIndex}`} className="cwui-input" value={row.helloInterval} spellCheck={false} onChange={(event) => updateOspfInterface(area.key, row.key, { helloInterval: event.target.value })} /></td>
                          <td><input id={`cw-vr-ospf-if-dead-${areaIndex}-${rowIndex}`} className="cwui-input" value={row.deadCounts} spellCheck={false} onChange={(event) => updateOspfInterface(area.key, row.key, { deadCounts: event.target.value })} /></td>
                          <td><input id={`cw-vr-ospf-if-auth-${areaIndex}-${rowIndex}`} className="cwui-input" value={row.authentication} spellCheck={false} onChange={(event) => updateOspfInterface(area.key, row.key, { authentication: event.target.value })} /></td>
                          <td><input id={`cw-vr-ospf-if-bfd-${areaIndex}-${rowIndex}`} className="cwui-input" value={row.bfd} spellCheck={false} onChange={(event) => updateOspfInterface(area.key, row.key, { bfd: event.target.value })} /></td>
                          <td><button type="button" className="cwui-btn" onClick={() => removeOspfInterface(area.key, row.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </fieldset>
          ))}
            </>
          ) : null}
          {detailSubTab === 'advanced' ? (
            <div className="cwui-check-grid">
            <CwFormRow label={isEnglish ? 'RFC 1583 Compatibility' : 'RFC 1583 兼容'}>
              <label className="cwui-check"><input id="cw-vr-ospf-rfc" type="checkbox" checked={editor.ospfRfc1583} onChange={(event) => updateEditor({ ospfRfc1583: event.target.checked })} /><span>{isEnglish ? 'RFC 1583 Compatibility' : 'RFC 1583 兼容'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'SPF Calculation Delay' : 'SPF 计算延迟'}>
              <input id="cw-vr-ospf-spf" className="cwui-input" value={editor.ospfSpfDelay} spellCheck={false} onChange={(event) => updateEditor({ ospfSpfDelay: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'LSA Interval' : 'LSA 间隔'}>
              <input id="cw-vr-ospf-lsa" className="cwui-input" value={editor.ospfLsaInterval} spellCheck={false} onChange={(event) => updateEditor({ ospfLsaInterval: event.target.value })} />
            </CwFormRow>
            </div>
          ) : null}
          {detailSubTab === 'auth' ? (<div className="cwui-acl-help">{isEnglish ? 'OSPF authentication profiles are not modeled in this console; interface authentication fields remain editable under Areas.' : '当前控制台尚未建模 OSPF 认证配置表；区域接口中的认证配置字段仍可在“区域”页签中编辑。'}</div>) : null}
          {detailSubTab === 'export' ? (<div className="cwui-acl-help">{isEnglish ? 'OSPF export rules are not modeled in this console; existing configuration is preserved.' : '当前控制台尚未建模 OSPF 导出规则；现有配置将保持不变。'}</div>) : null}
        </fieldset>
                </>
              ) : null}
              {detailTab === 'ospfv3' ? (
                <>
        <fieldset className="cwui-fieldset">
          <legend>OSPFv3</legend>
          {detailSubTab === 'areas' ? (
            <>
          <div className="cwui-section-title">
            {isEnglish ? 'OSPFv3 Areas' : 'OSPFv3 区域'}
            <button type="button" className="cwui-btn" onClick={addOspfv3Area}>{isEnglish ? 'Add OSPFv3 Area' : '添加 OSPFv3 区域'}</button>
          </div>
              <div className="cwui-check-grid">
            <CwFormRow label={isEnglish ? 'Enable OSPFv3' : '启用 OSPFv3'}>
              <label className="cwui-check"><input id="cw-vr-ospfv3-enable" type="checkbox" checked={editor.ospfv3Enabled} onChange={(event) => updateEditor({ ospfv3Enabled: event.target.checked })} /><span>{isEnglish ? 'Enable OSPFv3' : '启用 OSPFv3'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Reject Default Route' : '拒绝默认路由'}>
              <label className="cwui-check"><input id="cw-vr-ospfv3-reject" type="checkbox" checked={editor.ospfv3RejectDefault} onChange={(event) => updateEditor({ ospfv3RejectDefault: event.target.checked })} /><span>{isEnglish ? 'Reject Default Route' : '拒绝默认路由'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Allow Redistribute Default Route' : '允许重分发默认路由'}>
              <label className="cwui-check"><input id="cw-vr-ospfv3-allow" type="checkbox" checked={editor.ospfv3AllowRedistDefault} onChange={(event) => updateEditor({ ospfv3AllowRedistDefault: event.target.checked })} /><span>{isEnglish ? 'Allow Redistribute Default Route' : '允许重分发默认路由'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Router ID' : '路由器 ID'}>
              <input id="cw-vr-ospfv3-routerid" className="cwui-input" value={editor.ospfv3RouterId} spellCheck={false} onChange={(event) => updateEditor({ ospfv3RouterId: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Global BFD Profile' : '全局 BFD 配置文件'}>
              <input id="cw-vr-ospfv3-globalbfd" className="cwui-input" value={editor.ospfv3GlobalBfd} spellCheck={false} onChange={(event) => updateEditor({ ospfv3GlobalBfd: event.target.value })} />
            </CwFormRow>
              </div>
          {editor.ospfv3Areas.map((area, areaIndex) => (
            <fieldset className="cwui-fieldset" key={area.key}>
              <legend>{isEnglish ? `Area ${areaIndex + 1}` : `区域 ${areaIndex + 1}`}</legend>
              <div className="cwui-check-grid">
                <CwFormRow label={isEnglish ? 'Area ID' : '区域 ID'}>
                  <input id={`cw-vr-ospfv3-area-id-${areaIndex}`} className="cwui-input" value={area.name} spellCheck={false} placeholder="0.0.0.0" onChange={(event) => updateOspfv3Area(area.key, { name: event.target.value })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Area Type' : '区域类型'}>
                  <select id={`cw-vr-ospfv3-area-type-${areaIndex}`} className="cwui-select" value={area.type} onChange={(event) => updateOspfv3Area(area.key, { type: event.target.value as Ospfv3AreaDraft['type'] })}>
                    <option value="normal">{isEnglish ? 'Normal' : '正常'}</option>
                    <option value="stub">Stub</option>
                    <option value="nssa">NSSA</option>
                  </select>
                </CwFormRow>
                {area.type !== 'normal' ? (
                  <>
                    <CwFormRow label={isEnglish ? 'Accept Summary' : '接受摘要'}>
                      <label className="cwui-check"><input id={`cw-vr-ospfv3-area-accept-${areaIndex}`} type="checkbox" checked={area.acceptSummary} onChange={(event) => updateOspfv3Area(area.key, { acceptSummary: event.target.checked })} /><span>{isEnglish ? 'Accept Summary' : '接受摘要'}</span></label>
                    </CwFormRow>
                    <CwFormRow label={isEnglish ? 'Advertise Default Route' : '发布默认路由'}>
                      <label className="cwui-check"><input id={`cw-vr-ospfv3-area-advertise-${areaIndex}`} type="checkbox" checked={area.defaultRouteAdvertise} onChange={(event) => updateOspfv3Area(area.key, { defaultRouteAdvertise: event.target.checked })} /><span>{isEnglish ? 'Advertise Default Route' : '发布默认路由'}</span></label>
                    </CwFormRow>
                    {area.defaultRouteAdvertise ? (
                      <CwFormRow label={isEnglish ? 'Default Route Metric' : '默认路由度量值'}>
                        <input id={`cw-vr-ospfv3-area-metric-${areaIndex}`} className="cwui-input" value={area.defaultRouteMetric} spellCheck={false} onChange={(event) => updateOspfv3Area(area.key, { defaultRouteMetric: event.target.value })} />
                      </CwFormRow>
                    ) : null}
                  </>
                ) : null}
              </div>
              <div className="cwui-section-title">
                {isEnglish ? 'Area Interfaces' : '区域接口'}
                <button type="button" className="cwui-btn" onClick={() => addOspfv3Interface(area.key)}>{isEnglish ? 'Add OSPFv3 Interface' : '添加 OSPFv3 接口'}</button>
                <button type="button" className="cwui-btn" onClick={() => removeOspfv3Area(area.key)}>{isEnglish ? 'Remove Area' : '移除区域'}</button>
              </div>
              {area.interfaces.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No interfaces in this area.' : '此区域尚未配置接口。'}</div> : (
                <div className="cwui-auth-grid-wrap">
                  <table className="cwui-auth-grid cwui-vr-rip-grid">
                    <thead><tr><th>{isEnglish ? 'Interface' : '接口'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>{isEnglish ? 'Instance ID' : '实例 ID'}</th><th>{isEnglish ? 'Passive' : '被动'}</th><th>{isEnglish ? 'Link Type' : '链路类型'}</th><th>{isEnglish ? 'Metric' : '度量值'}</th><th>{isEnglish ? 'Priority' : '优先级'}</th><th>Hello</th><th>{isEnglish ? 'Dead Counts' : '失效计数'}</th><th>{isEnglish ? 'Auth Profile' : '认证配置文件'}</th><th>BFD</th><th /></tr></thead>
                    <tbody>
                      {area.interfaces.map((row, rowIndex) => (
                        <tr key={row.key}>
                          <td><select id={`cw-vr-ospfv3-if-name-${areaIndex}-${rowIndex}`} className="cwui-select" value={row.name} onChange={(event) => updateOspfv3Interface(area.key, row.key, { name: event.target.value })}>
                            <option value="" />
                            {[...new Set([...routingInterfaceNames, row.name].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                          </select></td>
                          <td><input id={`cw-vr-ospfv3-if-enable-${areaIndex}-${rowIndex}`} type="checkbox" checked={row.enable} onChange={(event) => updateOspfv3Interface(area.key, row.key, { enable: event.target.checked })} /></td>
                          <td><input id={`cw-vr-ospfv3-if-instance-${areaIndex}-${rowIndex}`} className="cwui-input" value={row.instanceId} spellCheck={false} onChange={(event) => updateOspfv3Interface(area.key, row.key, { instanceId: event.target.value })} /></td>
                          <td><input id={`cw-vr-ospfv3-if-passive-${areaIndex}-${rowIndex}`} type="checkbox" checked={row.passive} onChange={(event) => updateOspfv3Interface(area.key, row.key, { passive: event.target.checked })} /></td>
                          <td><select id={`cw-vr-ospfv3-if-linktype-${areaIndex}-${rowIndex}`} className="cwui-select" value={row.linkType} onChange={(event) => updateOspfv3Interface(area.key, row.key, { linkType: event.target.value as Ospfv3InterfaceDraft['linkType'] })}>
                            <option value="broadcast">Broadcast</option><option value="p2p">P2P</option><option value="p2mp">P2MP</option>
                          </select></td>
                          <td><input id={`cw-vr-ospfv3-if-metric-${areaIndex}-${rowIndex}`} className="cwui-input" value={row.metric} spellCheck={false} onChange={(event) => updateOspfv3Interface(area.key, row.key, { metric: event.target.value })} /></td>
                          <td><input id={`cw-vr-ospfv3-if-priority-${areaIndex}-${rowIndex}`} className="cwui-input" value={row.priority} spellCheck={false} onChange={(event) => updateOspfv3Interface(area.key, row.key, { priority: event.target.value })} /></td>
                          <td><input id={`cw-vr-ospfv3-if-hello-${areaIndex}-${rowIndex}`} className="cwui-input" value={row.helloInterval} spellCheck={false} onChange={(event) => updateOspfv3Interface(area.key, row.key, { helloInterval: event.target.value })} /></td>
                          <td><input id={`cw-vr-ospfv3-if-dead-${areaIndex}-${rowIndex}`} className="cwui-input" value={row.deadCounts} spellCheck={false} onChange={(event) => updateOspfv3Interface(area.key, row.key, { deadCounts: event.target.value })} /></td>
                          <td><input id={`cw-vr-ospfv3-if-auth-${areaIndex}-${rowIndex}`} className="cwui-input" value={row.authentication} spellCheck={false} onChange={(event) => updateOspfv3Interface(area.key, row.key, { authentication: event.target.value })} /></td>
                          <td><input id={`cw-vr-ospfv3-if-bfd-${areaIndex}-${rowIndex}`} className="cwui-input" value={row.bfd} spellCheck={false} onChange={(event) => updateOspfv3Interface(area.key, row.key, { bfd: event.target.value })} /></td>
                          <td><button type="button" className="cwui-btn" onClick={() => removeOspfv3Interface(area.key, row.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </fieldset>
          ))}
            </>
          ) : null}
          {detailSubTab === 'advanced' ? (
            <div className="cwui-check-grid">
            <CwFormRow label={isEnglish ? 'Disable Transit Traffic' : '禁用中转流量'}>
              <label className="cwui-check"><input id="cw-vr-ospfv3-disable-transit" type="checkbox" checked={editor.ospfv3DisableTransitTraffic} onChange={(event) => updateEditor({ ospfv3DisableTransitTraffic: event.target.checked })} /><span>{isEnglish ? 'Disable Transit Traffic' : '禁用中转流量'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'SPF Calculation Delay' : 'SPF 计算延迟'}>
              <input id="cw-vr-ospfv3-spf" className="cwui-input" value={editor.ospfv3SpfDelay} spellCheck={false} onChange={(event) => updateEditor({ ospfv3SpfDelay: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'LSA Interval' : 'LSA 间隔'}>
              <input id="cw-vr-ospfv3-lsa" className="cwui-input" value={editor.ospfv3LsaInterval} spellCheck={false} onChange={(event) => updateEditor({ ospfv3LsaInterval: event.target.value })} />
            </CwFormRow>
            </div>
          ) : null}
          {detailSubTab === 'auth' ? (<div className="cwui-acl-help">{isEnglish ? 'OSPFv3 authentication profiles are not modeled in this console; interface authentication fields remain editable under Areas.' : '当前控制台尚未建模 OSPFv3 认证配置表；区域接口中的认证配置字段仍可在“区域”页签中编辑。'}</div>) : null}
          {detailSubTab === 'export' ? (<div className="cwui-acl-help">{isEnglish ? 'OSPFv3 export rules are not modeled in this console; existing configuration is preserved.' : '当前控制台尚未建模 OSPFv3 导出规则；现有配置将保持不变。'}</div>) : null}
        </fieldset>
                </>
              ) : null}
              {detailTab === 'multicast' ? (
                <>
        <fieldset className="cwui-fieldset">
          <legend>{isEnglish ? 'Multicast' : '组播'}</legend>
          {detailSubTab === 'rp' ? (
            <>
          <div className="cwui-check-grid">
            <CwFormRow label={isEnglish ? 'Enable Multicast' : '启用组播'}>
              <label className="cwui-check"><input id="cw-vr-mcast-enable" type="checkbox" checked={editor.multicastEnabled} onChange={(event) => updateEditor({ multicastEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable Multicast' : '启用组播'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Route Ageout Time' : '路由老化时间'}>
              <input id="cw-vr-mcast-ageout" className="cwui-input" value={editor.multicastRouteAgeout} spellCheck={false} onChange={(event) => updateEditor({ multicastRouteAgeout: event.target.value })} />
            </CwFormRow>
          </div>
          <div className="cwui-section-title">{isEnglish ? 'Local Rendezvous Point' : '本地汇聚点'}</div>
          <div className="cwui-check-grid">
            <CwFormRow label={isEnglish ? 'Enable Local RP' : '启用本地 RP'}>
              <label className="cwui-check"><input id="cw-vr-mcast-localrp-enable" type="checkbox" checked={editor.multicastLocalRpEnabled} onChange={(event) => updateEditor({ multicastLocalRpEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable Local RP' : '启用本地 RP'}</span></label>
            </CwFormRow>
            {editor.multicastLocalRpEnabled ? (
              <>
                <CwFormRow label={isEnglish ? 'RP Interface' : 'RP 接口'}>
                  <select id="cw-vr-mcast-localrp-if" className="cwui-select" value={editor.multicastLocalRpInterface} onChange={(event) => updateEditor({ multicastLocalRpInterface: event.target.value })}>
                    <option value="" />
                    {routingInterfaceNames.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'RP Address' : 'RP 地址'}>
                  <input id="cw-vr-mcast-localrp-address" className="cwui-input" value={editor.multicastLocalRpAddress} spellCheck={false} placeholder="198.51.100.1/24" onChange={(event) => updateEditor({ multicastLocalRpAddress: event.target.value })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Group Addresses' : '组地址'}>
                  <input id="cw-vr-mcast-localrp-groups" className="cwui-input" value={editor.multicastLocalRpGroups} spellCheck={false} placeholder="239.0.0.0/8" onChange={(event) => updateEditor({ multicastLocalRpGroups: event.target.value })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Override Learned RP' : '覆盖已学习 RP'}>
                  <label className="cwui-check"><input id="cw-vr-mcast-localrp-override" type="checkbox" checked={editor.multicastLocalRpOverride} onChange={(event) => updateEditor({ multicastLocalRpOverride: event.target.checked })} /><span>{isEnglish ? 'Override Learned RP' : '覆盖已学习 RP'}</span></label>
                </CwFormRow>
              </>
            ) : null}
          </div>
          <div className="cwui-section-title">{isEnglish ? 'Candidate Rendezvous Point' : '候选汇聚点'}</div>
          <div className="cwui-check-grid">
            <CwFormRow label={isEnglish ? 'Enable Candidate RP' : '启用候选 RP'}>
              <label className="cwui-check"><input id="cw-vr-mcast-cand-enable" type="checkbox" checked={editor.multicastCandidateRpEnabled} onChange={(event) => updateEditor({ multicastCandidateRpEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable Candidate RP' : '启用候选 RP'}</span></label>
            </CwFormRow>
            {editor.multicastCandidateRpEnabled ? (
              <>
                <CwFormRow label={isEnglish ? 'RP Interface' : 'RP 接口'}>
                  <select id="cw-vr-mcast-cand-if" className="cwui-select" value={editor.multicastCandidateRpInterface} onChange={(event) => updateEditor({ multicastCandidateRpInterface: event.target.value })}>
                    <option value="" />
                    {routingInterfaceNames.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'RP Address' : 'RP 地址'}>
                  <input id="cw-vr-mcast-cand-address" className="cwui-input" value={editor.multicastCandidateRpAddress} spellCheck={false} placeholder="198.51.100.1/24" onChange={(event) => updateEditor({ multicastCandidateRpAddress: event.target.value })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Priority' : '优先级'}>
                  <input id="cw-vr-mcast-cand-priority" className="cwui-input" value={editor.multicastCandidateRpPriority} spellCheck={false} onChange={(event) => updateEditor({ multicastCandidateRpPriority: event.target.value })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Advertisement Interval' : '通告间隔'}>
                  <input id="cw-vr-mcast-cand-advertisement" className="cwui-input" value={editor.multicastCandidateRpAdvertisement} spellCheck={false} onChange={(event) => updateEditor({ multicastCandidateRpAdvertisement: event.target.value })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Group Addresses' : '组地址'}>
                  <input id="cw-vr-mcast-cand-groups" className="cwui-input" value={editor.multicastCandidateRpGroups} spellCheck={false} placeholder="239.2.0.0/16" onChange={(event) => updateEditor({ multicastCandidateRpGroups: event.target.value })} />
                </CwFormRow>
              </>
            ) : null}
          </div>
          <div className="cwui-section-title">
            {isEnglish ? 'External Rendezvous Points' : '外部汇聚点'}
            <button type="button" className="cwui-btn" onClick={addMulticastExternalRp}>{isEnglish ? 'Add External RP' : '添加外部 RP'}</button>
          </div>
          {editor.multicastExternalRps.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No external RPs configured.' : '尚未配置外部 RP。'}</div> : (
            <div className="cwui-auth-grid-wrap">
              <table className="cwui-auth-grid cwui-vr-rip-grid">
                <thead><tr><th>{isEnglish ? 'RP Address' : 'RP 地址'}</th><th>{isEnglish ? 'Group Addresses' : '组地址'}</th><th>{isEnglish ? 'Override' : '覆盖'}</th><th /></tr></thead>
                <tbody>
                  {editor.multicastExternalRps.map((row, index) => (
                    <tr key={row.key}>
                      <td><input id={`cw-vr-mcast-ext-name-${index}`} className="cwui-input" value={row.name} spellCheck={false} placeholder="203.0.113.1" onChange={(event) => updateMulticastExternalRp(row.key, { name: event.target.value })} /></td>
                      <td><input id={`cw-vr-mcast-ext-groups-${index}`} className="cwui-input" value={row.groups} spellCheck={false} placeholder="239.1.0.0/16" onChange={(event) => updateMulticastExternalRp(row.key, { groups: event.target.value })} /></td>
                      <td><input id={`cw-vr-mcast-ext-override-${index}`} type="checkbox" checked={row.override} onChange={(event) => updateMulticastExternalRp(row.key, { override: event.target.checked })} /></td>
                      <td><button type="button" className="cwui-btn" onClick={() => removeMulticastExternalRp(row.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
            </>
          ) : null}
          {detailSubTab === 'interfaces' ? (
            <>
          <div className="cwui-section-title">
            {isEnglish ? 'Multicast Interface Groups' : '组播接口组'}
            <button type="button" className="cwui-btn" onClick={addMulticastInterfaceGroup}>{isEnglish ? 'Add Interface Group' : '添加接口组'}</button>
          </div>
          {editor.multicastInterfaceGroups.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No multicast interface groups configured.' : '尚未配置组播接口组。'}</div> : (
            <div className="cwui-auth-grid-wrap">
              <table className="cwui-auth-grid cwui-vr-rip-grid">
                <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Description' : '描述'}</th><th>{isEnglish ? 'Interfaces' : '接口'}</th><th>{isEnglish ? 'IGMP Enable' : '启用 IGMP'}</th><th>{isEnglish ? 'Version' : '版本'}</th><th>{isEnglish ? 'Query Interval' : '查询间隔'}</th><th>{isEnglish ? 'Max Query Response' : '最大查询响应'}</th><th>{isEnglish ? 'Last Member Query' : '最后成员查询'}</th><th>{isEnglish ? 'Immediate Leave' : '立即离开'}</th><th>{isEnglish ? 'Robustness' : '健壮性'}</th><th /></tr></thead>
                <tbody>
                  {editor.multicastInterfaceGroups.map((group, index) => (
                    <tr key={group.key}>
                      <td><input id={`cw-vr-mcast-group-name-${index}`} className="cwui-input" value={group.name} spellCheck={false} onChange={(event) => updateMulticastInterfaceGroup(group.key, { name: event.target.value })} /></td>
                      <td><input id={`cw-vr-mcast-group-desc-${index}`} className="cwui-input" value={group.description} spellCheck={false} onChange={(event) => updateMulticastInterfaceGroup(group.key, { description: event.target.value })} /></td>
                      <td><input id={`cw-vr-mcast-group-ifaces-${index}`} className="cwui-input" value={group.interfaces} spellCheck={false} placeholder="ethernet1/1, ethernet1/2" onChange={(event) => updateMulticastInterfaceGroup(group.key, { interfaces: event.target.value })} /></td>
                      <td><input id={`cw-vr-mcast-group-igmp-enable-${index}`} type="checkbox" checked={group.igmpEnabled} onChange={(event) => updateMulticastInterfaceGroup(group.key, { igmpEnabled: event.target.checked })} /></td>
                      <td><select id={`cw-vr-mcast-group-version-${index}`} className="cwui-select" value={group.igmpVersion} onChange={(event) => updateMulticastInterfaceGroup(group.key, { igmpVersion: event.target.value === '1' ? '1' : event.target.value === '2' ? '2' : '3' })}><option value="1">1</option><option value="2">2</option><option value="3">3</option></select></td>
                      <td><input id={`cw-vr-mcast-group-query-${index}`} className="cwui-input" value={group.queryInterval} spellCheck={false} onChange={(event) => updateMulticastInterfaceGroup(group.key, { queryInterval: event.target.value })} /></td>
                      <td><input id={`cw-vr-mcast-group-maxresp-${index}`} className="cwui-input" value={group.maxQueryResponse} spellCheck={false} onChange={(event) => updateMulticastInterfaceGroup(group.key, { maxQueryResponse: event.target.value })} /></td>
                      <td><input id={`cw-vr-mcast-group-lastmember-${index}`} className="cwui-input" value={group.lastMemberQuery} spellCheck={false} onChange={(event) => updateMulticastInterfaceGroup(group.key, { lastMemberQuery: event.target.value })} /></td>
                      <td><input id={`cw-vr-mcast-group-immediate-${index}`} type="checkbox" checked={group.immediateLeave} onChange={(event) => updateMulticastInterfaceGroup(group.key, { immediateLeave: event.target.checked })} /></td>
                      <td><select id={`cw-vr-mcast-group-robustness-${index}`} className="cwui-select" value={group.robustness} onChange={(event) => updateMulticastInterfaceGroup(group.key, { robustness: event.target.value as MulticastInterfaceGroupDraft['robustness'] })}><option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="4">4</option><option value="5">5</option><option value="6">6</option><option value="7">7</option></select></td>
                      <td><button type="button" className="cwui-btn" onClick={() => removeMulticastInterfaceGroup(group.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="cwui-section-title">{isEnglish ? 'Multicast Group Permissions & PIM' : '组播组权限与 PIM'}</div>
          {editor.multicastInterfaceGroups.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'Add an interface group first.' : '请先添加接口组。'}</div> : (
            <>
              <CwFormRow label={isEnglish ? 'Interface Group' : '接口组'}>
                <select id="cw-vr-mcast-perm-group" className="cwui-select" value={selectedMcastGroup?.key ?? ''} onChange={(event) => setMcastGroupKey(event.target.value)}>
                  {editor.multicastInterfaceGroups.map((group) => <option key={group.key} value={group.key}>{group.name || (isEnglish ? '(unnamed)' : '（未命名）')}</option>)}
                </select>
              </CwFormRow>
              {selectedMcastGroup ? (
                <>
                  <div className="cwui-check-grid">
                    <CwFormRow label={isEnglish ? 'Enable PIM Sparse Mode' : '启用 PIM 稀疏模式'}>
                      <label className="cwui-check"><input id="cw-vr-mcast-pim-enable" type="checkbox" checked={selectedMcastGroup.pimEnabled} onChange={(event) => updateSelectedMcastGroup({ pimEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable PIM Sparse Mode' : '启用 PIM 稀疏模式'}</span></label>
                    </CwFormRow>
                    <CwFormRow label={isEnglish ? 'BSR Border' : 'BSR 边界'}>
                      <label className="cwui-check"><input id="cw-vr-mcast-pim-bsr" type="checkbox" checked={selectedMcastGroup.bsrBorder} onChange={(event) => updateSelectedMcastGroup({ bsrBorder: event.target.checked })} /><span>{isEnglish ? 'BSR Border' : 'BSR 边界'}</span></label>
                    </CwFormRow>
                    <CwFormRow label={isEnglish ? 'Assert Interval' : '断言间隔'}>
                      <input id="cw-vr-mcast-pim-assert" className="cwui-input" value={selectedMcastGroup.assertInterval} spellCheck={false} onChange={(event) => updateSelectedMcastGroup({ assertInterval: event.target.value })} />
                    </CwFormRow>
                    <CwFormRow label={isEnglish ? 'Hello Interval' : 'Hello 间隔'}>
                      <input id="cw-vr-mcast-pim-hello" className="cwui-input" value={selectedMcastGroup.helloInterval} spellCheck={false} onChange={(event) => updateSelectedMcastGroup({ helloInterval: event.target.value })} />
                    </CwFormRow>
                    <CwFormRow label={isEnglish ? 'Join/Prune Interval' : 'Join/Prune 间隔'}>
                      <input id="cw-vr-mcast-pim-join" className="cwui-input" value={selectedMcastGroup.joinPruneInterval} spellCheck={false} onChange={(event) => updateSelectedMcastGroup({ joinPruneInterval: event.target.value })} />
                    </CwFormRow>
                    <CwFormRow label={isEnglish ? 'DR Priority' : 'DR 优先级'}>
                      <input id="cw-vr-mcast-pim-dr" className="cwui-input" value={selectedMcastGroup.drPriority} spellCheck={false} onChange={(event) => updateSelectedMcastGroup({ drPriority: event.target.value })} />
                    </CwFormRow>
                  </div>
                  <div className="cwui-section-title">
                    {isEnglish ? 'ASM Group Permissions' : 'ASM 组权限'}
                    <button type="button" className="cwui-btn" onClick={addMcastAsmRule}>{isEnglish ? 'Add ASM Rule' : '添加 ASM 规则'}</button>
                  </div>
                  {selectedMcastGroup.asmRules.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No ASM group permissions configured.' : '尚未配置 ASM 组权限。'}</div> : (
                    <div className="cwui-auth-grid-wrap">
                      <table className="cwui-auth-grid cwui-vr-rip-grid">
                        <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Group Address' : '组地址'}</th><th>{isEnglish ? 'Included' : '包含'}</th><th /></tr></thead>
                        <tbody>
                          {selectedMcastGroup.asmRules.map((rule, index) => (
                            <tr key={rule.key}>
                              <td><input id={`cw-vr-mcast-asm-name-${index}`} className="cwui-input" value={rule.name} spellCheck={false} onChange={(event) => updateMcastAsmRule(rule.key, { name: event.target.value })} /></td>
                              <td><input id={`cw-vr-mcast-asm-group-${index}`} className="cwui-input" value={rule.groupAddress} spellCheck={false} placeholder="239.0.0.0/8" onChange={(event) => updateMcastAsmRule(rule.key, { groupAddress: event.target.value })} /></td>
                              <td><input id={`cw-vr-mcast-asm-included-${index}`} type="checkbox" checked={rule.included} onChange={(event) => updateMcastAsmRule(rule.key, { included: event.target.checked })} /></td>
                              <td><button type="button" className="cwui-btn" onClick={() => removeMcastAsmRule(rule.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <div className="cwui-section-title">
                    {isEnglish ? 'SSM Group Permissions' : 'SSM 组权限'}
                    <button type="button" className="cwui-btn" onClick={addMcastSsmRule}>{isEnglish ? 'Add SSM Rule' : '添加 SSM 规则'}</button>
                  </div>
                  {selectedMcastGroup.ssmRules.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No SSM group permissions configured.' : '尚未配置 SSM 组权限。'}</div> : (
                    <div className="cwui-auth-grid-wrap">
                      <table className="cwui-auth-grid cwui-vr-rip-grid">
                        <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Group Address' : '组地址'}</th><th>{isEnglish ? 'Source Address' : '源地址'}</th><th>{isEnglish ? 'Included' : '包含'}</th><th /></tr></thead>
                        <tbody>
                          {selectedMcastGroup.ssmRules.map((rule, index) => (
                            <tr key={rule.key}>
                              <td><input id={`cw-vr-mcast-ssm-name-${index}`} className="cwui-input" value={rule.name} spellCheck={false} onChange={(event) => updateMcastSsmRule(rule.key, { name: event.target.value })} /></td>
                              <td><input id={`cw-vr-mcast-ssm-group-${index}`} className="cwui-input" value={rule.groupAddress} spellCheck={false} placeholder="232.0.0.0/8" onChange={(event) => updateMcastSsmRule(rule.key, { groupAddress: event.target.value })} /></td>
                              <td><input id={`cw-vr-mcast-ssm-source-${index}`} className="cwui-input" value={rule.sourceAddress} spellCheck={false} placeholder="198.51.100.1/24" onChange={(event) => updateMcastSsmRule(rule.key, { sourceAddress: event.target.value })} /></td>
                              <td><input id={`cw-vr-mcast-ssm-included-${index}`} type="checkbox" checked={rule.included} onChange={(event) => updateMcastSsmRule(rule.key, { included: event.target.checked })} /></td>
                              <td><button type="button" className="cwui-btn" onClick={() => removeMcastSsmRule(rule.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              ) : null}
            </>
          )}
            </>
          ) : null}
          {detailSubTab === 'spt' ? (
            <>
          <div className="cwui-section-title">
            {isEnglish ? 'SPT Thresholds' : 'SPT 阈值'}
            <button type="button" className="cwui-btn" onClick={addMulticastSpt}>{isEnglish ? 'Add SPT Threshold' : '添加 SPT 阈值'}</button>
          </div>
          {editor.multicastSpt.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No SPT thresholds configured.' : '尚未配置 SPT 阈值。'}</div> : (
            <div className="cwui-auth-grid-wrap">
              <table className="cwui-auth-grid cwui-vr-rip-grid">
                <thead><tr><th>{isEnglish ? 'Group' : '组'}</th><th>{isEnglish ? 'Threshold' : '阈值'}</th><th /></tr></thead>
                <tbody>
                  {editor.multicastSpt.map((row, index) => (
                    <tr key={row.key}>
                      <td><input id={`cw-vr-mcast-spt-name-${index}`} className="cwui-input" value={row.name} spellCheck={false} placeholder="232.0.0.0/8" onChange={(event) => updateMulticastSpt(row.key, { name: event.target.value })} /></td>
                      <td><input id={`cw-vr-mcast-spt-threshold-${index}`} className="cwui-input" value={row.threshold} spellCheck={false} onChange={(event) => updateMulticastSpt(row.key, { threshold: event.target.value })} /></td>
                      <td><button type="button" className="cwui-btn" onClick={() => removeMulticastSpt(row.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
            </>
          ) : null}
          {detailSubTab === 'ssm' ? (
            <>
          <div className="cwui-section-title">
            {isEnglish ? 'SSM Address Space' : 'SSM 地址空间'}
            <button type="button" className="cwui-btn" onClick={addMulticastSsm}>{isEnglish ? 'Add SSM Rule' : '添加 SSM 规则'}</button>
          </div>
          {editor.multicastSsm.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No SSM rules configured.' : '尚未配置 SSM 规则。'}</div> : (
            <div className="cwui-auth-grid-wrap">
              <table className="cwui-auth-grid cwui-vr-rip-grid">
                <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Group Address' : '组地址'}</th><th>{isEnglish ? 'Included' : '包含'}</th><th /></tr></thead>
                <tbody>
                  {editor.multicastSsm.map((row, index) => (
                    <tr key={row.key}>
                      <td><input id={`cw-vr-mcast-ssm-name-${index}`} className="cwui-input" value={row.name} spellCheck={false} onChange={(event) => updateMulticastSsm(row.key, { name: event.target.value })} /></td>
                      <td><input id={`cw-vr-mcast-ssm-group-${index}`} className="cwui-input" value={row.groupAddress} spellCheck={false} placeholder="232.0.0.0/8" onChange={(event) => updateMulticastSsm(row.key, { groupAddress: event.target.value })} /></td>
                      <td><input id={`cw-vr-mcast-ssm-included-${index}`} type="checkbox" checked={row.included} onChange={(event) => updateMulticastSsm(row.key, { included: event.target.checked })} /></td>
                      <td><button type="button" className="cwui-btn" onClick={() => removeMulticastSsm(row.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
            </>
          ) : null}
          {detailSubTab === 'advanced' ? (<div className="cwui-acl-help">{isEnglish ? 'Additional advanced multicast options are not modeled in this console; existing configuration is preserved.' : '当前控制台尚未建模更多组播高级选项；现有配置将保持不变。'}</div>) : null}
        </fieldset>
                </>
              ) : null}
              {detailTab === 'bgp' ? (
                <>
          {detailSubTab === 'import' ? (
            <>
          <div className="cwui-section-title">
            {isEnglish ? 'BGP Import Policy' : 'BGP 导入策略'}
            <button type="button" className="cwui-btn" onClick={addBgpImportRule}>{isEnglish ? 'Add Import Rule' : '添加导入规则'}</button>
          </div>
          {editor.bgpImportRules.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No BGP import policy rules configured.' : '尚未配置 BGP 导入策略规则。'}</div> : (
            <div className="cwui-auth-grid-wrap">
              <table className="cwui-auth-grid cwui-vr-rip-grid">
                <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>{isEnglish ? 'Used By' : '应用对等体组'}</th><th>{isEnglish ? 'Route Table' : '路由表'}</th><th>{isEnglish ? 'Next Hops' : '下一跳'}</th><th>{isEnglish ? 'Match MED' : '匹配 MED'}</th><th>{isEnglish ? 'Action' : '动作'}</th><th>{isEnglish ? 'Local Pref' : '本地优先级'}</th><th>MED</th><th>{isEnglish ? 'Weight' : '权重'}</th><th /></tr></thead>
                <tbody>
                  {editor.bgpImportRules.map((rule, index) => (
                    <tr key={rule.key}>
                      <td><input id={`cw-vr-bgp-import-name-${index}`} className="cwui-input" value={rule.name} spellCheck={false} onChange={(event) => updateBgpImportRule(rule.key, { name: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-import-enable-${index}`} type="checkbox" checked={rule.enable} onChange={(event) => updateBgpImportRule(rule.key, { enable: event.target.checked })} /></td>
                      <td><input id={`cw-vr-bgp-import-usedby-${index}`} className="cwui-input" value={rule.usedBy} spellCheck={false} onChange={(event) => updateBgpImportRule(rule.key, { usedBy: event.target.value })} /></td>
                      <td><select id={`cw-vr-bgp-import-table-${index}`} className="cwui-select" value={rule.routeTable} onChange={(event) => updateBgpImportRule(rule.key, { routeTable: event.target.value === 'multicast' ? 'multicast' : event.target.value === 'both' ? 'both' : 'unicast' })}><option value="unicast">{isEnglish ? 'Unicast' : '单播'}</option><option value="multicast">{isEnglish ? 'Multicast' : '组播'}</option><option value="both">{isEnglish ? 'Both' : '两者'}</option></select></td>
                      <td><input id={`cw-vr-bgp-import-nexthops-${index}`} className="cwui-input" value={rule.nexthops} spellCheck={false} onChange={(event) => updateBgpImportRule(rule.key, { nexthops: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-import-matchmed-${index}`} className="cwui-input" value={rule.matchMed} spellCheck={false} onChange={(event) => updateBgpImportRule(rule.key, { matchMed: event.target.value })} /></td>
                      <td><select id={`cw-vr-bgp-import-action-${index}`} className="cwui-select" value={rule.action} onChange={(event) => updateBgpImportRule(rule.key, { action: event.target.value === 'deny' ? 'deny' : 'allow' })}><option value="allow">Allow</option><option value="deny">Deny</option></select></td>
                      <td><input id={`cw-vr-bgp-import-localpref-${index}`} className="cwui-input" value={rule.localPreference} spellCheck={false} onChange={(event) => updateBgpImportRule(rule.key, { localPreference: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-import-med-${index}`} className="cwui-input" value={rule.med} spellCheck={false} onChange={(event) => updateBgpImportRule(rule.key, { med: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-import-weight-${index}`} className="cwui-input" value={rule.weight} spellCheck={false} onChange={(event) => updateBgpImportRule(rule.key, { weight: event.target.value })} /></td>
                      <td><button type="button" className="cwui-btn" onClick={() => removeBgpImportRule(rule.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
            </>
          ) : null}
          {detailSubTab === 'export' ? (
            <>
          <div className="cwui-section-title">
            {isEnglish ? 'BGP Export Policy' : 'BGP 导出策略'}
            <button type="button" className="cwui-btn" onClick={addBgpExportRule}>{isEnglish ? 'Add Export Rule' : '添加导出规则'}</button>
          </div>
          {editor.bgpExportRules.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No BGP export policy rules configured.' : '尚未配置 BGP 导出策略规则。'}</div> : (
            <div className="cwui-auth-grid-wrap">
              <table className="cwui-auth-grid cwui-vr-rip-grid">
                <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>{isEnglish ? 'Used By' : '应用对等体组'}</th><th>{isEnglish ? 'Route Table' : '路由表'}</th><th>{isEnglish ? 'Next Hops' : '下一跳'}</th><th>{isEnglish ? 'Match MED' : '匹配 MED'}</th><th>{isEnglish ? 'Action' : '动作'}</th><th>{isEnglish ? 'Local Pref' : '本地优先级'}</th><th>MED</th><th>{isEnglish ? 'Weight' : '权重'}</th><th /></tr></thead>
                <tbody>
                  {editor.bgpExportRules.map((rule, index) => (
                    <tr key={rule.key}>
                      <td><input id={`cw-vr-bgp-export-name-${index}`} className="cwui-input" value={rule.name} spellCheck={false} onChange={(event) => updateBgpExportRule(rule.key, { name: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-export-enable-${index}`} type="checkbox" checked={rule.enable} onChange={(event) => updateBgpExportRule(rule.key, { enable: event.target.checked })} /></td>
                      <td><input id={`cw-vr-bgp-export-usedby-${index}`} className="cwui-input" value={rule.usedBy} spellCheck={false} onChange={(event) => updateBgpExportRule(rule.key, { usedBy: event.target.value })} /></td>
                      <td><select id={`cw-vr-bgp-export-table-${index}`} className="cwui-select" value={rule.routeTable} onChange={(event) => updateBgpExportRule(rule.key, { routeTable: event.target.value === 'multicast' ? 'multicast' : event.target.value === 'both' ? 'both' : 'unicast' })}><option value="unicast">{isEnglish ? 'Unicast' : '单播'}</option><option value="multicast">{isEnglish ? 'Multicast' : '组播'}</option><option value="both">{isEnglish ? 'Both' : '两者'}</option></select></td>
                      <td><input id={`cw-vr-bgp-export-nexthops-${index}`} className="cwui-input" value={rule.nexthops} spellCheck={false} onChange={(event) => updateBgpExportRule(rule.key, { nexthops: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-export-matchmed-${index}`} className="cwui-input" value={rule.matchMed} spellCheck={false} onChange={(event) => updateBgpExportRule(rule.key, { matchMed: event.target.value })} /></td>
                      <td><select id={`cw-vr-bgp-export-action-${index}`} className="cwui-select" value={rule.action} onChange={(event) => updateBgpExportRule(rule.key, { action: event.target.value === 'deny' ? 'deny' : 'allow' })}><option value="allow">Allow</option><option value="deny">Deny</option></select></td>
                      <td><input id={`cw-vr-bgp-export-localpref-${index}`} className="cwui-input" value={rule.localPreference} spellCheck={false} onChange={(event) => updateBgpExportRule(rule.key, { localPreference: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-export-med-${index}`} className="cwui-input" value={rule.med} spellCheck={false} onChange={(event) => updateBgpExportRule(rule.key, { med: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-export-weight-${index}`} className="cwui-input" value={rule.weight} spellCheck={false} onChange={(event) => updateBgpExportRule(rule.key, { weight: event.target.value })} /></td>
                      <td><button type="button" className="cwui-btn" onClick={() => removeBgpExportRule(rule.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
            </>
          ) : null}
          {['general', 'advanced', 'peer-group', 'aggregate', 'redist-rules'].includes(detailSubTab) ? (
        <fieldset className="cwui-fieldset">
          <legend>BGP</legend>
          {detailSubTab === 'peer-group' ? (
            <>
          <div className="cwui-section-title">
            {isEnglish ? 'BGP Peer Groups' : 'BGP 对等体组'}
            <button type="button" className="cwui-btn" onClick={addBgpPeerGroup}>{isEnglish ? 'Add BGP Peer Group' : '添加 BGP 对等体组'}</button>
          </div>
            </>
          ) : null}
          {detailSubTab === 'general' ? (
            <div className="cwui-check-grid">
            <CwFormRow label={isEnglish ? 'Enable BGP' : '启用 BGP'}>
              <label className="cwui-check"><input id="cw-vr-bgp-enable" type="checkbox" checked={editor.bgpEnabled} onChange={(event) => updateEditor({ bgpEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable BGP' : '启用 BGP'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Router ID' : '路由器 ID'}>
              <input id="cw-vr-bgp-routerid" className="cwui-input" value={editor.bgpRouterId} spellCheck={false} onChange={(event) => updateEditor({ bgpRouterId: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Local AS' : '本地 AS'}>
              <input id="cw-vr-bgp-localas" className="cwui-input" value={editor.bgpLocalAs} spellCheck={false} onChange={(event) => updateEditor({ bgpLocalAs: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Global BFD Profile' : '全局 BFD 配置文件'}>
              <input id="cw-vr-bgp-globalbfd" className="cwui-input" value={editor.bgpGlobalBfd} spellCheck={false} onChange={(event) => updateEditor({ bgpGlobalBfd: event.target.value })} />
            </CwFormRow>
            </div>
          ) : null}
          {detailSubTab === 'advanced' ? (
            <div className="cwui-check-grid">
            <CwFormRow label={isEnglish ? 'Reject Default Route' : '拒绝默认路由'}>
              <label className="cwui-check"><input id="cw-vr-bgp-reject" type="checkbox" checked={editor.bgpRejectDefault} onChange={(event) => updateEditor({ bgpRejectDefault: event.target.checked })} /><span>{isEnglish ? 'Reject Default Route' : '拒绝默认路由'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Allow Redistribute Default Route' : '允许重分发默认路由'}>
              <label className="cwui-check"><input id="cw-vr-bgp-allow" type="checkbox" checked={editor.bgpAllowRedistDefault} onChange={(event) => updateEditor({ bgpAllowRedistDefault: event.target.checked })} /><span>{isEnglish ? 'Allow Redistribute Default Route' : '允许重分发默认路由'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Install Route' : '安装路由'}>
              <label className="cwui-check"><input id="cw-vr-bgp-install" type="checkbox" checked={editor.bgpInstallRoute} onChange={(event) => updateEditor({ bgpInstallRoute: event.target.checked })} /><span>{isEnglish ? 'Install Route' : '安装路由'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'ECMP Multi-AS' : '多 AS ECMP'}>
              <label className="cwui-check"><input id="cw-vr-bgp-ecmp" type="checkbox" checked={editor.bgpEcmpMultiAs} onChange={(event) => updateEditor({ bgpEcmpMultiAs: event.target.checked })} /><span>{isEnglish ? 'ECMP Multi-AS' : '多 AS ECMP'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Enforce First AS' : '强制首 AS'}>
              <label className="cwui-check"><input id="cw-vr-bgp-enforce" type="checkbox" checked={editor.bgpEnforceFirstAs} onChange={(event) => updateEditor({ bgpEnforceFirstAs: event.target.checked })} /><span>{isEnglish ? 'Enforce First AS' : '强制首 AS'}</span></label>
            </CwFormRow>
            </div>
          ) : null}
          {detailSubTab === 'peer-group' ? (
            <>
          {editor.bgpPeerGroups.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No BGP peer groups configured.' : '尚未配置 BGP 对等体组。'}</div> : editor.bgpPeerGroups.map((group, groupIndex) => (
            <fieldset className="cwui-fieldset" key={group.key}>
              <legend>{isEnglish ? `Peer Group ${groupIndex + 1}` : `对等体组 ${groupIndex + 1}`}</legend>
              <div className="cwui-check-grid">
                <CwFormRow label={isEnglish ? 'Peer Group Name' : '对等体组名称'}>
                  <input id={`cw-vr-bgp-group-name-${groupIndex}`} className="cwui-input" value={group.name} spellCheck={false} onChange={(event) => updateBgpPeerGroup(group.key, { name: event.target.value })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Enable' : '启用'}>
                  <label className="cwui-check"><input id={`cw-vr-bgp-group-enable-${groupIndex}`} type="checkbox" checked={group.enable} onChange={(event) => updateBgpPeerGroup(group.key, { enable: event.target.checked })} /><span>{isEnglish ? 'Enable' : '启用'}</span></label>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Peer Group Type' : '对等体组类型'}>
                  <select id={`cw-vr-bgp-group-type-${groupIndex}`} className="cwui-select" value={group.type} onChange={(event) => updateBgpPeerGroup(group.key, { type: event.target.value === 'ibgp' ? 'ibgp' : 'ebgp' })}>
                    <option value="ebgp">eBGP</option><option value="ibgp">iBGP</option>
                  </select>
                </CwFormRow>
              </div>
              <div className="cwui-section-title">
                {isEnglish ? 'Peers' : '对等体'}
                <button type="button" className="cwui-btn" onClick={() => addBgpPeer(group.key)}>{isEnglish ? 'Add BGP Peer' : '添加 BGP 对等体'}</button>
                <button type="button" className="cwui-btn" onClick={() => removeBgpPeerGroup(group.key)}>{isEnglish ? 'Remove Peer Group' : '移除对等体组'}</button>
              </div>
              {group.peers.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No peers in this group.' : '此对等体组尚未配置对等体。'}</div> : (
                <div className="cwui-auth-grid-wrap">
                  <table className="cwui-auth-grid cwui-vr-rip-grid">
                    <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>{isEnglish ? 'Peer AS' : '对端 AS'}</th><th>AFI</th><th>{isEnglish ? 'Local Interface' : '本端接口'}</th><th>{isEnglish ? 'Local IP' : '本端 IP'}</th><th>{isEnglish ? 'Peer IP' : '对端 IP'}</th><th>{isEnglish ? 'Multihop' : '多跳'}</th><th>{isEnglish ? 'Auth Profile' : '认证配置文件'}</th><th>BFD</th><th /></tr></thead>
                    <tbody>
                      {group.peers.map((peer, peerIndex) => (
                        <tr key={peer.key}>
                          <td><input id={`cw-vr-bgp-peer-name-${groupIndex}-${peerIndex}`} className="cwui-input" value={peer.name} spellCheck={false} onChange={(event) => updateBgpPeer(group.key, peer.key, { name: event.target.value })} /></td>
                          <td><input id={`cw-vr-bgp-peer-enable-${groupIndex}-${peerIndex}`} type="checkbox" checked={peer.enable} onChange={(event) => updateBgpPeer(group.key, peer.key, { enable: event.target.checked })} /></td>
                          <td><input id={`cw-vr-bgp-peer-as-${groupIndex}-${peerIndex}`} className="cwui-input" value={peer.peerAs} spellCheck={false} onChange={(event) => updateBgpPeer(group.key, peer.key, { peerAs: event.target.value })} /></td>
                          <td><select id={`cw-vr-bgp-peer-afi-${groupIndex}-${peerIndex}`} className="cwui-select" value={peer.addressFamily} onChange={(event) => updateBgpPeer(group.key, peer.key, { addressFamily: event.target.value === 'ipv6' ? 'ipv6' : 'ipv4' })}><option value="ipv4">IPv4</option><option value="ipv6">IPv6</option></select></td>
                          <td><select id={`cw-vr-bgp-peer-localif-${groupIndex}-${peerIndex}`} className="cwui-select" value={peer.localInterface} onChange={(event) => updateBgpPeer(group.key, peer.key, { localInterface: event.target.value })}>
                            <option value="" />
                            {[...new Set([...routingInterfaceNames, peer.localInterface].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                          </select></td>
                          <td><input id={`cw-vr-bgp-peer-localip-${groupIndex}-${peerIndex}`} className="cwui-input" value={peer.localIp} spellCheck={false} placeholder="198.51.100.1/24" onChange={(event) => updateBgpPeer(group.key, peer.key, { localIp: event.target.value })} /></td>
                          <td><input id={`cw-vr-bgp-peer-peerip-${groupIndex}-${peerIndex}`} className="cwui-input" value={peer.peerIp} spellCheck={false} placeholder="203.0.113.2" onChange={(event) => updateBgpPeer(group.key, peer.key, { peerIp: event.target.value })} /></td>
                          <td><input id={`cw-vr-bgp-peer-multihop-${groupIndex}-${peerIndex}`} className="cwui-input" value={peer.multihop} spellCheck={false} onChange={(event) => updateBgpPeer(group.key, peer.key, { multihop: event.target.value })} /></td>
                          <td><input id={`cw-vr-bgp-peer-auth-${groupIndex}-${peerIndex}`} className="cwui-input" value={peer.authentication} spellCheck={false} onChange={(event) => updateBgpPeer(group.key, peer.key, { authentication: event.target.value })} /></td>
                          <td><input id={`cw-vr-bgp-peer-bfd-${groupIndex}-${peerIndex}`} className="cwui-input" value={peer.bfd} spellCheck={false} onChange={(event) => updateBgpPeer(group.key, peer.key, { bfd: event.target.value })} /></td>
                          <td><button type="button" className="cwui-btn" onClick={() => removeBgpPeer(group.key, peer.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </fieldset>
          ))}
            </>
          ) : null}
          {detailSubTab === 'redist-rules' ? (
            <>
          <div className="cwui-section-title">
            {isEnglish ? 'BGP Redistribution Rules' : 'BGP 重分发规则'}
            <button type="button" className="cwui-btn" onClick={addBgpRedistRule}>{isEnglish ? 'Add Redistribution Rule' : '添加重分发规则'}</button>
          </div>
          {editor.ripRedistProfiles.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'Add a redistribution profile before creating BGP redistribution rules.' : '请先添加重分发配置文件，再创建 BGP 重分发规则。'}</div> : editor.bgpRedistRules.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No BGP redistribution rules configured.' : '尚未配置 BGP 重分发规则。'}</div> : (
            <div className="cwui-auth-grid-wrap">
              <table className="cwui-auth-grid cwui-vr-rip-grid">
                <thead><tr><th>{isEnglish ? 'Redistribution Profile' : '重分发配置文件'}</th><th>AFI</th><th>{isEnglish ? 'Route Table' : '路由表'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>Origin</th><th>MED</th><th>{isEnglish ? 'Local Pref' : '本地优先级'}</th><th>{isEnglish ? 'AS Path Limit' : 'AS 路径限制'}</th><th>Community</th><th>{isEnglish ? 'Ext Community' : '扩展 Community'}</th><th>{isEnglish ? 'Metric' : '度量值'}</th><th /></tr></thead>
                <tbody>
                  {editor.bgpRedistRules.map((rule, index) => (
                    <tr key={rule.key}>
                      <td><select id={`cw-vr-bgp-redist-name-${index}`} className="cwui-select" value={rule.name} onChange={(event) => updateBgpRedistRule(rule.key, { name: event.target.value })}>
                        <option value="" />
                        {[...new Set([...editor.ripRedistProfiles.map((profile) => profile.name), rule.name].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                      </select></td>
                      <td><select id={`cw-vr-bgp-redist-afi-${index}`} className="cwui-select" value={rule.addressFamily} onChange={(event) => updateBgpRedistRule(rule.key, { addressFamily: event.target.value === 'ipv6' ? 'ipv6' : 'ipv4' })}><option value="ipv4">IPv4</option><option value="ipv6">IPv6</option></select></td>
                      <td><select id={`cw-vr-bgp-redist-table-${index}`} className="cwui-select" value={rule.routeTable} onChange={(event) => updateBgpRedistRule(rule.key, { routeTable: event.target.value === 'multicast' ? 'multicast' : event.target.value === 'both' ? 'both' : 'unicast' })}>
                        <option value="unicast">{isEnglish ? 'Unicast' : '单播'}</option><option value="multicast">{isEnglish ? 'Multicast' : '组播'}</option><option value="both">{isEnglish ? 'Both' : '两者'}</option>
                      </select></td>
                      <td><input id={`cw-vr-bgp-redist-enable-${index}`} type="checkbox" checked={rule.enable} onChange={(event) => updateBgpRedistRule(rule.key, { enable: event.target.checked })} /></td>
                      <td><select id={`cw-vr-bgp-redist-origin-${index}`} className="cwui-select" value={rule.setOrigin} onChange={(event) => updateBgpRedistRule(rule.key, { setOrigin: event.target.value === 'igp' ? 'igp' : event.target.value === 'egp' ? 'egp' : 'incomplete' })}>
                        <option value="igp">IGP</option><option value="egp">EGP</option><option value="incomplete">Incomplete</option>
                      </select></td>
                      <td><input id={`cw-vr-bgp-redist-med-${index}`} className="cwui-input" value={rule.setMed} spellCheck={false} onChange={(event) => updateBgpRedistRule(rule.key, { setMed: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-redist-localpref-${index}`} className="cwui-input" value={rule.setLocalPref} spellCheck={false} onChange={(event) => updateBgpRedistRule(rule.key, { setLocalPref: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-redist-aslimit-${index}`} className="cwui-input" value={rule.setAsPathLimit} spellCheck={false} onChange={(event) => updateBgpRedistRule(rule.key, { setAsPathLimit: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-redist-community-${index}`} className="cwui-input" value={rule.setCommunity} spellCheck={false} onChange={(event) => updateBgpRedistRule(rule.key, { setCommunity: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-redist-extcommunity-${index}`} className="cwui-input" value={rule.setExtendedCommunity} spellCheck={false} onChange={(event) => updateBgpRedistRule(rule.key, { setExtendedCommunity: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-redist-metric-${index}`} className="cwui-input" value={rule.metric} spellCheck={false} onChange={(event) => updateBgpRedistRule(rule.key, { metric: event.target.value })} /></td>
                      <td><button type="button" className="cwui-btn" onClick={() => removeBgpRedistRule(rule.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
            </>
          ) : null}
          {detailSubTab === 'aggregate' ? (
            <>
          <div className="cwui-section-title">
            {isEnglish ? 'BGP Aggregation' : 'BGP 聚合'}
            <button type="button" className="cwui-btn" onClick={addBgpAggregation}>{isEnglish ? 'Add Aggregation' : '添加聚合'}</button>
          </div>
          {editor.bgpAggregations.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No BGP aggregation rules configured.' : '尚未配置 BGP 聚合规则。'}</div> : (
            <div className="cwui-auth-grid-wrap">
              <table className="cwui-auth-grid cwui-vr-rip-grid">
                <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Prefix' : '前缀'}</th><th>{isEnglish ? 'Enable' : '启用'}</th><th>Summary</th><th>AS-Set</th><th>{isEnglish ? 'Local Pref' : '本地优先级'}</th><th>MED</th><th>{isEnglish ? 'Weight' : '权重'}</th><th>{isEnglish ? 'Next Hop' : '下一跳'}</th><th>Origin</th><th>{isEnglish ? 'AS Path Limit' : 'AS 路径限制'}</th><th /></tr></thead>
                <tbody>
                  {editor.bgpAggregations.map((rule, index) => (
                    <tr key={rule.key}>
                      <td><input id={`cw-vr-bgp-agg-name-${index}`} className="cwui-input" value={rule.name} spellCheck={false} onChange={(event) => updateBgpAggregation(rule.key, { name: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-agg-prefix-${index}`} className="cwui-input" value={rule.prefix} spellCheck={false} placeholder="10.10.0.0/16" onChange={(event) => updateBgpAggregation(rule.key, { prefix: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-agg-enable-${index}`} type="checkbox" checked={rule.enable} onChange={(event) => updateBgpAggregation(rule.key, { enable: event.target.checked })} /></td>
                      <td><input id={`cw-vr-bgp-agg-summary-${index}`} type="checkbox" checked={rule.summary} onChange={(event) => updateBgpAggregation(rule.key, { summary: event.target.checked })} /></td>
                      <td><input id={`cw-vr-bgp-agg-asset-${index}`} type="checkbox" checked={rule.asSet} onChange={(event) => updateBgpAggregation(rule.key, { asSet: event.target.checked })} /></td>
                      <td><input id={`cw-vr-bgp-agg-localpref-${index}`} className="cwui-input" value={rule.localPreference} spellCheck={false} onChange={(event) => updateBgpAggregation(rule.key, { localPreference: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-agg-med-${index}`} className="cwui-input" value={rule.med} spellCheck={false} onChange={(event) => updateBgpAggregation(rule.key, { med: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-agg-weight-${index}`} className="cwui-input" value={rule.weight} spellCheck={false} onChange={(event) => updateBgpAggregation(rule.key, { weight: event.target.value })} /></td>
                      <td><input id={`cw-vr-bgp-agg-nexthop-${index}`} className="cwui-input" value={rule.nexthop} spellCheck={false} placeholder="198.51.100.1" onChange={(event) => updateBgpAggregation(rule.key, { nexthop: event.target.value })} /></td>
                      <td><select id={`cw-vr-bgp-agg-origin-${index}`} className="cwui-select" value={rule.origin} onChange={(event) => updateBgpAggregation(rule.key, { origin: event.target.value === 'igp' ? 'igp' : event.target.value === 'egp' ? 'egp' : 'incomplete' })}><option value="igp">IGP</option><option value="egp">EGP</option><option value="incomplete">Incomplete</option></select></td>
                      <td><input id={`cw-vr-bgp-agg-aslimit-${index}`} className="cwui-input" value={rule.asPathLimit} spellCheck={false} onChange={(event) => updateBgpAggregation(rule.key, { asPathLimit: event.target.value })} /></td>
                      <td><button type="button" className="cwui-btn" onClick={() => removeBgpAggregation(rule.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
            </>
          ) : null}
        </fieldset>
          ) : null}
          {detailSubTab === 'conditional' ? (<div className="cwui-acl-help">{isEnglish ? 'BGP conditional advertisement is not modeled in this console; existing configuration is preserved.' : '当前控制台尚未建模 BGP 条件通告；现有配置将保持不变。'}</div>) : null}
                </>
              ) : null}
            </div>
          </div>
        {formError ? <div className="cwui-form-error">{formError}</div> : null}
      </div>
    </CwDialog>
  ) : null

  return (
    <div className="cwui-page cwui-vr-page">
      {error ? <div className="cwui-banner cwui-banner-error">{error}</div> : null}
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：虚拟路由器编辑已禁用。'}</div> : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid
        groups={[{ columns }]}
        rows={rows}
        rowKey={(row) => row.key}
        selectedKeys={selectedKeys}
        onSelectKeys={setSelectedKeys}
        loading={loading}
        isEnglish={isEnglish}
      />
      <CwActionBar actions={actions} />
      {dialog}
    </div>
  )
}
