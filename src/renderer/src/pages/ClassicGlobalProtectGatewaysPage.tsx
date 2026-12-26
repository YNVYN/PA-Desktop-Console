import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleMinus,
  CirclePlus,
  FileDown,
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
import { useSharedLogForwardingProfiles } from '../lib/logForwardingProfiles'
import { DEFAULT_GP_AUTH_OVERRIDE, validateGpAuthOverride, type GpAuthOverrideValues } from '../lib/gpAuthOverride'
import { messageOf, unwrap } from '../lib/api'
import {
  applyEditor,
  cleanupGatewayNetworkBindings,
  cleanupGatewaySiteToSiteBindings,
  defaultEditor,
  defaultNetworkBinding,
  defaultSiteClient,
  ensureGatewayNetworkBinding,
  ensureGatewaySiteToSiteBinding,
  readEditor,
  readNetworkBinding,
  readSiteClient,
  validDnsValue,
  validLocalIp,
  validName,
  validPoolValue,
  validateGatewayAdvanced,
  validateGatewayHipNotifications,
  validateNetworkBinding,
  validateSiteClient,
  type GatewayEditor,
  type HipNotificationRow
} from './GlobalProtectGatewaysPage'
import {
  collectGpInterfaceNames,
  collectTunnelNames,
  GP_OS_OPTIONS,
  gpChild,
  gpEntryNames,
  gpReadText,
  gpSetText,
  type GpTunnelConfigRow
} from './gpShared'
import { GpAuthGrid } from './classic/GpAuthGrid'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar,
  CwTagInput,
  CwTagSelect
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
type GatewayTab = 'general' | 'authentication' | 'agent' | 'satellite'
type AgentSubTab = 'tunnel' | 'client' | 'ippool' | 'network' | 'connection' | 'video' | 'hip'
type SatelliteSubTab = 'tunnel' | 'network' | 'route'
const TABS: Array<{ key: GatewayTab; en: string; zh: string }> = [
  { key: 'general', en: 'General', zh: '常规' },
  { key: 'authentication', en: 'Authentication', zh: '认证' },
  { key: 'agent', en: 'Agent', zh: 'Agent' },
  { key: 'satellite', en: 'Satellite', zh: '卫星' }
]
const AGENT_TABS: Array<{ key: AgentSubTab; en: string; zh: string }> = [
  { key: 'tunnel', en: 'Tunnel Settings', zh: '隧道设置' },
  { key: 'client', en: 'Client Settings', zh: '客户端设置' },
  { key: 'ippool', en: 'Client IP Pool', zh: '客户端 IP 地址池' },
  { key: 'network', en: 'Network Services', zh: '网络服务' },
  { key: 'connection', en: 'Connection Settings', zh: '连接设置' },
  { key: 'video', en: 'Video Traffic', zh: '视频流量' },
  { key: 'hip', en: 'HIP Notification', zh: 'HIP 通知' }
]

const SATELLITE_TABS: Array<{ key: SatelliteSubTab; en: string; zh: string }> = [
  { key: 'tunnel', en: 'Tunnel Settings', zh: '隧道设置' },
  { key: 'network', en: 'Network Settings', zh: '网络设置' },
  { key: 'route', en: 'Route Filter', zh: '路由过滤' }
]

const IP_FAMILIES = [
  { value: 'ipv4', en: 'IPv4 Only', zh: '仅 IPv4' },
  { value: 'ipv6', en: 'IPv6 Only', zh: '仅 IPv6' },
  { value: 'ipv4_ipv6', en: 'IPv4 and IPv6', zh: 'IPv4 与 IPv6' }
]

interface ClientSettingsDialogValue {
  authOverride: GpAuthOverrideValues
  sourceRegion: string
  sourceIpAddress: string
  retrieveFramedIpAddress: boolean
  authenticationServerIpPool: string
  splitAccessRoute: string
  splitExcludeAccessRoute: string
  splitIncludeApplications: string
  splitExcludeApplications: string
  splitIncludeDomains: string
  splitExcludeDomains: string
}

function validateClientSettingsDialog(value: ClientSettingsDialogValue, isEnglish: boolean, regionOptions: string[] = []): string | null {
  const authError = validateGpAuthOverride(value.authOverride, isEnglish)
  if (authError) return authError
  if (regionOptions.length > 0) {
    for (const region of value.sourceRegion.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)) {
      if (!regionOptions.includes(region)) return isEnglish ? `Source region “${region}” is not a valid region object.` : `源区域“${region}”不是有效的区域对象。`
    }
  }
  const lists: Array<{ labelEn: string; labelZh: string; value: string }> = [
    { labelEn: 'Source IP address', labelZh: '源 IP 地址', value: value.sourceIpAddress },
    { labelEn: 'Authentication server IP pool', labelZh: '认证服务器 IP 地址池', value: value.authenticationServerIpPool },
    { labelEn: 'Split tunneling access route', labelZh: '拆分隧道访问路由', value: value.splitAccessRoute },
    { labelEn: 'Split tunneling exclude access route', labelZh: '拆分隧道排除访问路由', value: value.splitExcludeAccessRoute }
  ]
  for (const list of lists) {
    for (const token of list.value.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)) {
      if (!validPoolValue(token)) {
        return isEnglish ? `Invalid ${list.labelEn} “${token}”; use an IP address, CIDR, or range.` : `${list.labelZh}“${token}”格式无效，请使用 IP 地址、CIDR 或地址范围。`
      }
    }
  }
  return null
}

function emptyTunnelRow(): GpTunnelConfigRow {
  return {
    originalName: '',
    name: '',
    sourceUser: 'any',
    os: 'Any',
    dnsServer: '',
    dnsSuffix: '',
    ipPool: '',
    noDirectAccess: false,
    sourceRegion: '',
    sourceIpAddress: '',
    retrieveFramedIpAddress: false,
    authenticationServerIpPool: '',
    splitAccessRoute: '',
    splitExcludeAccessRoute: '',
    splitIncludeApplications: '',
    splitExcludeApplications: '',
    splitIncludeDomains: '',
    splitExcludeDomains: '',
    authOverride: { ...DEFAULT_GP_AUTH_OVERRIDE },
    entry: null
  }
}

export function ClassicGlobalProtectGatewaysPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const logForwardingProfiles = useSharedLogForwardingProfiles()
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'global-protect' },
      { key: 'global-protect-gateway' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/global-protect/global-protect-gateway`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<string[]>([])
  const [tunnels, setTunnels] = useState<string[]>([])
  const [bindings, setBindings] = useState<XmlElement[]>([])
  const [site2siteBindings, setSite2siteBindings] = useState<XmlElement[]>([])
  const [sslProfiles, setSslProfiles] = useState<string[]>([])
  const [authProfiles, setAuthProfiles] = useState<string[]>([])
  const [hipProfiles, setHipProfiles] = useState<string[]>([])
  const [ipsecCryptoProfiles, setIpsecCryptoProfiles] = useState<string[]>([])
  const [gpIpsecCryptoProfiles, setGpIpsecCryptoProfiles] = useState<string[]>([])
  const [tunnelMonitorProfiles, setTunnelMonitorProfiles] = useState<string[]>([])
  const [regionOptions, setRegionOptions] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<GatewayEditor | null>(null)
  const [activeTab, setActiveTab] = useState<GatewayTab>('general')
  const [agentSubTab, setAgentSubTab] = useState<AgentSubTab>('tunnel')
  const [satelliteSubTab, setSatelliteSubTab] = useState<SatelliteSubTab>('tunnel')
  const [xAuthConfirm, setXAuthConfirm] = useState('')
  const [tunnelSelection, setTunnelSelection] = useState<number[]>([])
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [clientEditor, setClientEditor] = useState<{ index: number; value: ClientSettingsDialogValue } | null>(null)
  const [clientError, setClientError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']`
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const [result, ifaceResult, tunnelResult, bindingResult, site2siteResult, sslResult, authResult, hipResult, cryptoResult, monitorProfileResult, gpCryptoResult, predefinedRegionResult, vsysRegionResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/interface` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/interface/tunnel/units` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/tunnel/global-protect-gateway` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/tunnel/global-protect-site-to-site` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/ssl-tls-service-profile' })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/authentication-profile' })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/vsys/entry[@name='${vsysName}']/profiles/hip-profiles` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/ike/crypto-profiles/ipsec-crypto-profiles` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/profiles/tunnel-monitor` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/ike/crypto-profiles/global-protect-app-crypto-profiles` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/predefined/region' })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/vsys/entry[@name='${vsysName}']/region` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const ifaceSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }]
        const tunnelSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }, { key: 'tunnel' }, { key: 'units' }]
        const bindingSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'tunnel' }, { key: 'global-protect-gateway' }]
        setInterfaces(collectGpInterfaceNames(parseConfigResponse(ifaceResult.raw, ifaceSteps)))
        setTunnels(collectTunnelNames(parseConfigResponse(tunnelResult.raw, tunnelSteps)))
        setBindings((parseConfigResponse(bindingResult.raw, bindingSteps)?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const site2siteSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'tunnel' }, { key: 'global-protect-site-to-site' }]
        setSite2siteBindings((parseConfigResponse(site2siteResult.raw, site2siteSteps)?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        setSslProfiles(gpEntryNames(parseConfigResponse(sslResult.raw, [{ key: 'shared' }, { key: 'ssl-tls-service-profile' }])))
        setAuthProfiles(gpEntryNames(parseConfigResponse(authResult.raw, [{ key: 'shared' }, { key: 'authentication-profile' }])))
        const hipSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'profiles' }, { key: 'hip-profiles' }]
        setHipProfiles(gpEntryNames(parseConfigResponse(hipResult.raw, hipSteps)))
        setIpsecCryptoProfiles(gpEntryNames(parseConfigResponse(cryptoResult.raw, [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'ike' }, { key: 'crypto-profiles' }, { key: 'ipsec-crypto-profiles' }])))
        setTunnelMonitorProfiles(gpEntryNames(parseConfigResponse(monitorProfileResult.raw, [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'profiles' }, { key: 'tunnel-monitor' }])))
        setGpIpsecCryptoProfiles(gpEntryNames(parseConfigResponse(gpCryptoResult.raw, [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'ike' }, { key: 'crypto-profiles' }, { key: 'global-protect-app-crypto-profiles' }])))
        const regionSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'region' }]
        setRegionOptions([...new Set([
          ...gpEntryNames(parseConfigResponse(predefinedRegionResult.raw, [{ key: 'predefined' }, { key: 'region' }])),
          ...gpEntryNames(parseConfigResponse(vsysRegionResult.raw, regionSteps))
        ])].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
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
  }, [baseXPath, reloadKey, steps])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
    return sorted.map((entry) => {
      const name = entry.attributes.name ?? ''
      return { entry, name, data: readEditor(entry) }
    }).filter(({ name, data }) => {
      if (!needle) return true
      return [name, data.localInterface, data.localIp, data.remoteUserTunnel, ...data.clientAuthRows.map((row) => `${row.name} ${row.authProfile}`), ...data.tunnelConfigRows.map((row) => `${row.name} ${row.ipPool}`)].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const selectedEntries = useMemo(() => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')), [entries, selectedKeys])
  const hasSelection = selectedEntries.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultEditor(), entry: null })
    setXAuthConfirm('')
    setActiveTab('general')
    setTunnelSelection([])
    setFormError('')
    setDirty(false)
  }
  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    const base = readEditor(entry)
    const networkBinding = bindings.find((binding) => gpReadText(binding, 'tunnel-interface') === base.remoteUserTunnel)
    const siteBinding = site2siteBindings.find((binding) => gpReadText(binding, 'tunnel-interface') === base.satelliteTunnel)
    setEditor({ isNew: false, originalName: name, name, ...base, ...(networkBinding ? readNetworkBinding(networkBinding) : {}), ...(siteBinding ? readSiteClient(siteBinding) : {}), entry: cloneElement(entry) })
    setXAuthConfirm('')
    setActiveTab('general')
    setTunnelSelection([])
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<GatewayEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const siteClientForTunnel = (tunnel: string): Partial<GatewayEditor> => {
    const binding = site2siteBindings.find((item) => gpReadText(item, 'tunnel-interface') === tunnel.trim())
    return binding ? readSiteClient(binding) : defaultSiteClient()
  }

  const networkBindingForTunnel = (tunnel: string): Partial<GatewayEditor> => {
    const binding = bindings.find((item) => gpReadText(item, 'tunnel-interface') === tunnel.trim())
    return binding ? readNetworkBinding(binding) : defaultNetworkBinding()
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this GlobalProtect gateway will be lost on close.' : '当前 GlobalProtect 网关的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const requiredMissing = (candidate: GatewayEditor): boolean => !candidate.name.trim() || !candidate.localInterface
  const okDisabled = !editor || saving || requiredMissing(editor)

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a gateway name.' : '请输入网关名称。')
      return
    }
    if (!validName(name)) {
      setFormError(isEnglish ? 'Gateway name must start with a letter, contain up to 31 letters, numbers, dots, underscores or hyphens.' : '网关名称需以字母开头，最多 31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A GlobalProtect gateway with this name already exists.' : '已存在同名 GlobalProtect 网关。')
      return
    }
    if (!editor.localInterface) {
      setFormError(isEnglish ? 'Select the interface for the gateway.' : '请选择网关的接口。')
      return
    }
    if (interfaces.length > 0 && !interfaces.includes(editor.localInterface)) {
      setFormError(isEnglish ? 'Select an interface that exists on this device.' : '请选择设备上已存在的接口。')
      return
    }
    if (!validLocalIp(editor.localIp.trim())) {
      setFormError(isEnglish ? 'Local IP must include a mask, for example 192.168.240.1/24.' : '本地 IP 需为接口地址并包含掩码，例如 192.168.240.1/24。')
      return
    }
    if (editor.remoteUserTunnel && tunnels.length > 0 && !tunnels.includes(editor.remoteUserTunnel)) {
      setFormError(isEnglish ? 'Select a tunnel interface that exists on this device for the remote user tunnel.' : '请选择设备上已存在的隧道接口作为远程用户隧道。')
      return
    }
    if (editor.satelliteTunnel && tunnels.length > 0 && !tunnels.includes(editor.satelliteTunnel)) {
      setFormError(isEnglish ? 'Select a tunnel interface that exists on this device for the satellite tunnel.' : '请选择设备上已存在的隧道接口作为卫星隧道。')
      return
    }
    for (const row of editor.clientAuthRows) {
      const rowName = row.name.trim()
      if (!rowName) {
        setFormError(isEnglish ? 'Enter a name for every client authentication entry.' : '请为每条客户端认证配置填写名称。')
        return
      }
      if (!row.authProfile.trim()) {
        setFormError(isEnglish ? `Select an authentication profile for entry “${rowName}”.` : `请为认证配置“${rowName}”选择认证配置文件。`)
        return
      }
      if (authProfiles.length > 0 && !authProfiles.includes(row.authProfile)) {
        setFormError(isEnglish ? `Authentication profile “${row.authProfile}” was not found on this device.` : `未在设备上找到认证配置文件“${row.authProfile}”。`)
        return
      }
    }
    for (const row of editor.tunnelConfigRows) {
      if (!row.name.trim()) {
        setFormError(isEnglish ? 'Enter a name for every remote user tunnel configuration.' : '请为每条远程用户隧道配置填写名称。')
        return
      }
      if (!row.ipPool.trim()) {
        setFormError(isEnglish ? `Enter at least one IP pool for remote user tunnel “${row.name.trim()}”.` : `请为远程用户隧道“${row.name.trim()}”至少填写一个 IP 地址池。`)
        return
      }
      for (const pool of row.ipPool.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)) {
        if (!validPoolValue(pool)) {
          setFormError(isEnglish ? `Invalid IP pool “${pool}”; use CIDR or range, for example 10.20.0.0/24.` : `IP 地址池“${pool}”格式无效，请使用 CIDR 或地址范围，例如 10.20.0.0/24。`)
          return
        }
      }
      for (const server of row.dnsServer.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)) {
        if (!validDnsValue(server)) {
          setFormError(isEnglish ? `Invalid DNS server “${server}”; use an IPv4 or IPv6 address.` : `DNS 服务器“${server}”格式无效，请填写 IPv4 或 IPv6 地址。`)
          return
        }
      }
      const clientSettingsError = validateClientSettingsDialog({
        authOverride: row.authOverride,
        sourceRegion: row.sourceRegion,
        sourceIpAddress: row.sourceIpAddress,
        retrieveFramedIpAddress: row.retrieveFramedIpAddress,
        authenticationServerIpPool: row.authenticationServerIpPool,
        splitAccessRoute: row.splitAccessRoute,
        splitExcludeAccessRoute: row.splitExcludeAccessRoute,
        splitIncludeApplications: row.splitIncludeApplications,
        splitExcludeApplications: row.splitExcludeApplications,
        splitIncludeDomains: row.splitIncludeDomains,
        splitExcludeDomains: row.splitExcludeDomains
      }, isEnglish, regionOptions)
      if (clientSettingsError) {
        setFormError(`${row.name.trim()}: ${clientSettingsError}`)
        return
      }
    }
    if (editor.tunnelMode && editor.remoteUserTunnel && editor.networkThirdPartyEnabled) {
      const newPassword = editor.networkThirdPartyGroupPassword.trim()
      const confirm = xAuthConfirm.trim()
      if (newPassword && newPassword !== confirm) {
        setFormError(isEnglish ? 'Group password and confirmation do not match.' : '组密码与确认密码不一致。')
        return
      }
      if (!newPassword && confirm) {
        setFormError(isEnglish ? 'Enter the group password before confirming it.' : '请先输入组密码再填写确认密码。')
        return
      }
    }
    const networkBindingError = validateNetworkBinding(editor, isEnglish, gpIpsecCryptoProfiles)
    if (networkBindingError) {
      setFormError(networkBindingError)
      return
    }
    const siteClientError = validateSiteClient(editor, isEnglish, interfaces, ipsecCryptoProfiles, tunnelMonitorProfiles)
    if (siteClientError) {
      setFormError(siteClientError)
      return
    }
    const advancedError = validateGatewayAdvanced(editor, isEnglish)
    if (advancedError) {
      setFormError(advancedError)
      return
    }
    const hipError = validateGatewayHipNotifications(editor, isEnglish, hipProfiles)
    if (hipError) {
      setFormError(hipError)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      const previousTunnel = editor.isNew ? '' : gpReadText(editor.entry, 'remote-user-tunnel')
      const newTunnel = editor.tunnelMode ? editor.remoteUserTunnel.trim() : ''
      const staleBindings = previousTunnel && previousTunnel !== newTunnel
        ? bindings.filter((binding) => gpReadText(binding, 'tunnel-interface') === previousTunnel)
        : []
      const usedBindingName = await ensureGatewayNetworkBinding(editor, bindings)
      const previousSiteTunnel = editor.isNew ? '' : gpReadText(editor.entry, 'satellite-tunnel')
      const newSiteTunnel = editor.tunnelMode ? editor.satelliteTunnel.trim() : ''
      const staleSiteBindings = previousSiteTunnel && previousSiteTunnel !== newSiteTunnel
        ? site2siteBindings.filter((binding) => gpReadText(binding, 'tunnel-interface') === previousSiteTunnel)
        : []
      const usedSiteBindingName = await ensureGatewaySiteToSiteBinding(editor, site2siteBindings)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      if (staleBindings.length > 0) {
        try {
          await cleanupGatewayNetworkBindings(entries, previousTunnel, staleBindings, editor.isNew ? name : editor.originalName, usedBindingName)
        } catch (cleanupError) {
          notify(`${isEnglish ? 'Gateway saved, but old tunnel binding cleanup failed: ' : '网关已保存，但清理旧隧道绑定失败：'}${messageOf(cleanupError)}`, 'error')
        }
      }
      if (staleSiteBindings.length > 0) {
        try {
          await cleanupGatewaySiteToSiteBindings(entries, previousSiteTunnel, staleSiteBindings, editor.isNew ? name : editor.originalName, usedSiteBindingName)
        } catch (cleanupError) {
          notify(`${isEnglish ? 'Gateway saved, but old site-to-site binding cleanup failed: ' : '网关已保存，但清理旧站点到站点绑定失败：'}${messageOf(cleanupError)}`, 'error')
        }
      }
      notify(editor.isNew
        ? isEnglish ? `GlobalProtect gateway “${name}” created (not yet committed).` : `已创建 GlobalProtect 网关“${name}”（尚未提交）。`
        : isEnglish ? `GlobalProtect gateway “${name}” saved (not yet committed).` : `已保存 GlobalProtect 网关“${name}”（尚未提交）。`, 'success')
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
      title: isEnglish ? 'Delete GlobalProtect Gateway' : '删除 GlobalProtect 网关',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete GlobalProtect gateway “${selectedEntries[0].attributes.name ?? ''}”?` : `确定删除 GlobalProtect 网关“${selectedEntries[0].attributes.name ?? ''}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected GlobalProtect gateways?` : `确定删除选中的 ${selectedEntries.length} 个 GlobalProtect 网关吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      const selectedNames = new Set(selectedEntries.map((entry) => entry.attributes.name ?? ''))
      const remainingEntries = entries.filter((entry) => !selectedNames.has(entry.attributes.name ?? ''))
      for (const entry of selectedEntries) {
        const entryName = entry.attributes.name ?? ''
        const oldTunnel = gpReadText(entry, 'remote-user-tunnel')
        const staleBindings = oldTunnel
          ? bindings.filter((binding) => gpReadText(binding, 'tunnel-interface') === oldTunnel)
          : []
        const oldSiteTunnel = gpReadText(entry, 'satellite-tunnel')
        const staleSiteBindings = oldSiteTunnel
          ? site2siteBindings.filter((binding) => gpReadText(binding, 'tunnel-interface') === oldSiteTunnel)
          : []
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${entryName.replace(/'/g, '&apos;')}']` }))
        if (staleBindings.length > 0) {
          try {
            await cleanupGatewayNetworkBindings(remainingEntries, oldTunnel, staleBindings, entryName, '')
          } catch (cleanupError) {
            notify(`${isEnglish ? 'Gateway deleted, but old tunnel binding cleanup failed: ' : '网关已删除，但清理旧隧道绑定失败：'}${messageOf(cleanupError)}`, 'error')
          }
        }
        if (staleSiteBindings.length > 0) {
          try {
            await cleanupGatewaySiteToSiteBindings(remainingEntries, oldSiteTunnel, staleSiteBindings, entryName, '')
          } catch (cleanupError) {
            notify(`${isEnglish ? 'Gateway deleted, but old site-to-site binding cleanup failed: ' : '网关已删除，但清理旧站点到站点绑定失败：'}${messageOf(cleanupError)}`, 'error')
          }
        }
      }
      notify(isEnglish ? `${selectedEntries.length} GlobalProtect gateway(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个 GlobalProtect 网关（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Local Interface', 'Local IP', 'Tunnel', 'Max User', 'Info']
    const lines = rows.map(({ name, data }) => [name, vsysName, data.localInterface, data.localIp, data.remoteUserTunnel, '', data.tunnelConfigRows.length > 0 ? `${data.tunnelConfigRows.length} Config(s)` : ''].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'global-protect-gateways.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const updateTunnelRow = (index: number, patch: Partial<GpTunnelConfigRow>): void => {
    if (!editor) return
    updateEditor({ tunnelConfigRows: editor.tunnelConfigRows.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row) })
  }
  const addTunnelRow = (): void => {
    if (!editor) return
    updateEditor({ tunnelConfigRows: [...editor.tunnelConfigRows, emptyTunnelRow()] })
  }
  const removeTunnelRows = (): void => {
    if (!editor || tunnelSelection.length === 0) return
    updateEditor({ tunnelConfigRows: editor.tunnelConfigRows.filter((_, index) => !tunnelSelection.includes(index)) })
    setTunnelSelection([])
  }

  const addHipRow = (): void => {
    if (!editor) return
    const row: HipNotificationRow = {
      key: `hip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: hipProfiles[0] ?? '',
      matchMessage: '',
      matchShowAs: 'system-tray-balloon',
      matchIncludeAppList: false,
      notMatchMessage: '',
      notMatchShowAs: 'system-tray-balloon'
    }
    updateEditor({ hipNotifications: [...editor.hipNotifications, row] })
  }
  const updateHipRow = (key: string, patch: Partial<HipNotificationRow>): void => {
    if (!editor) return
    updateEditor({ hipNotifications: editor.hipNotifications.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }
  const removeHipRow = (key: string): void => {
    if (!editor) return
    updateEditor({ hipNotifications: editor.hipNotifications.filter((row) => row.key !== key) })
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 172, render: ({ entry, name }: (typeof rows)[number]) => <button type="button" className="cwui-link" title={name} onClick={(event) => { event.stopPropagation(); openEdit(entry) }}>{name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 172, render: () => vsysName },
    { key: 'interface', label: isEnglish ? 'LOCAL INTERFACE' : '本地接口', width: 172, render: ({ data }: (typeof rows)[number]) => data.localInterface || '—' },
    { key: 'ip', label: isEnglish ? 'LOCAL IP' : '本地 IP', width: 172, render: ({ data }: (typeof rows)[number]) => data.localIp || '—' },
    { key: 'tunnel', label: isEnglish ? 'TUNNEL' : '隧道', width: 172, render: ({ data }: (typeof rows)[number]) => data.remoteUserTunnel || '—' },
    { key: 'maxUser', label: isEnglish ? 'MAX USER' : '最大用户数', width: 172, render: () => '—' },
    { key: 'info', label: 'INFO', width: 172, render: ({ data }: (typeof rows)[number]) => data.tunnelConfigRows.length > 0 ? (isEnglish ? `${data.tunnelConfigRows.length} Config(s)` : `${data.tunnelConfigRows.length} 条配置`) : '' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  const interfaceOptions = useMemo(() => [...new Set([editor?.localInterface, ...interfaces].filter((value): value is string => Boolean(value)))], [editor?.localInterface, interfaces])
  const tunnelOptions = useMemo(() => [...new Set([editor?.remoteUserTunnel, editor?.satelliteTunnel, ...tunnels].filter((value): value is string => Boolean(value)))], [editor?.remoteUserTunnel, editor?.satelliteTunnel, tunnels])
  const sslOptions = useMemo(() => [...new Set([editor?.sslProfile, ...sslProfiles].filter((value): value is string => Boolean(value)))], [editor?.sslProfile, sslProfiles])

  const generalTab = editor ? (
    <>
      <CwFormRow label={isEnglish ? 'Name' : '名称'}>
        <input id="cw-gpgw-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
      </CwFormRow>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Network Settings' : '网络设置'}</legend>
        <CwFormRow label={isEnglish ? 'Interface' : '接口'}>
          <select id="cw-gpgw-interface" className={`cwui-select ${!editor.localInterface ? 'is-invalid' : ''}`} value={editor.localInterface} onChange={(event) => updateEditor({ localInterface: event.target.value })}>
            <option value="" />
            {interfaceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'IP Address Type' : 'IP 地址类型'}>
          <select id="cw-gpgw-ipfamily" className="cwui-select" value={editor.ipFamily} onChange={(event) => updateEditor({ ipFamily: event.target.value })}>
            {IP_FAMILIES.map((item) => <option key={item.value} value={item.value}>{isEnglish ? item.en : item.zh}</option>)}
          </select>
        </CwFormRow>
        <CwFormRow label={editor.ipFamily === 'ipv6' ? (isEnglish ? 'IPv6 Address' : 'IPv6 地址') : isEnglish ? 'IPv4 Address' : 'IPv4 地址'}>
          <select id="cw-gpgw-ip" className="cwui-select" value={editor.localIp} onChange={(event) => updateEditor({ localIp: event.target.value })}>
            <option value="">{isEnglish ? 'None' : '无'}</option>
            {editor.localIp ? <option value={editor.localIp}>{editor.localIp}</option> : null}
          </select>
        </CwFormRow>
      </fieldset>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Log Settings' : '日志设置'}</legend>
        <CwFormRow label="">
          <label className="cwui-check"><input type="checkbox" checked={editor.logSuccess} onChange={(event) => updateEditor({ logSuccess: event.target.checked })} /><span>{isEnglish ? 'Log Successful SSL Handshake' : '记录成功 SSL 握手'}</span></label>
        </CwFormRow>
        <CwFormRow label="">
          <label className="cwui-check"><input type="checkbox" checked={editor.logFail} onChange={(event) => updateEditor({ logFail: event.target.checked })} /><span>{isEnglish ? 'Log Unsuccessful SSL Handshake' : '记录失败 SSL 握手'}</span></label>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Log Forwarding' : '日志转发'}>
          <select id="cw-gpgw-log-forwarding" className="cwui-select" value={editor.logSetting} onChange={(event) => updateEditor({ logSetting: event.target.value })}>
            <option value="">{isEnglish ? 'None' : '无'}</option>
            {[...new Set([...(editor.logSetting ? [editor.logSetting] : []), ...logForwardingProfiles])]
              .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
              .map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </CwFormRow>
      </fieldset>
    </>
  ) : null

  const authenticationTab = editor ? (
    <>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Server Authentication' : '服务器认证'}</legend>
        <CwFormRow label={isEnglish ? 'SSL/TLS Service Profile' : 'SSL/TLS 服务配置'}>
          <select id="cw-gpgw-ssl" className="cwui-select" value={editor.sslProfile} onChange={(event) => updateEditor({ sslProfile: event.target.value })}>
            <option value="">{isEnglish ? 'None' : '无'}</option>
            {sslOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Certificate Profile' : '证书配置文件'}>
          <input id="cw-gpgw-cert" className="cwui-input" value={editor.certProfile} spellCheck={false} onChange={(event) => updateEditor({ certProfile: event.target.value })} />
        </CwFormRow>
      </fieldset>
      <div className="cwui-section-title">{isEnglish ? 'Client Authentication' : '客户端认证'}</div>
      <GpAuthGrid rows={editor.clientAuthRows} authProfiles={authProfiles} showDefaultBrowser={false} onChange={(rows) => updateEditor({ clientAuthRows: rows })} isEnglish={isEnglish} />
      <CwFormRow label="">
        <label className="cwui-check"><input type="checkbox" checked={editor.blockQuarantined} onChange={(event) => updateEditor({ blockQuarantined: event.target.checked })} /><span>{isEnglish ? 'Block login for quarantined devices' : '阻止隔离设备登录'}</span></label>
      </CwFormRow>
    </>
  ) : null

  const agentPanel = editor ? (
    <>
      <div className="cwui-dialog-tabs" role="tablist">
        {AGENT_TABS.map((tab) => (
          <button key={tab.key} type="button" role="tab" aria-selected={agentSubTab === tab.key} className={`cwui-dialog-tab ${agentSubTab === tab.key ? 'is-active' : ''}`} onClick={() => setAgentSubTab(tab.key)}>{isEnglish ? tab.en : tab.zh}</button>
        ))}
      </div>
      {agentSubTab === 'tunnel' ? (<>
      <fieldset className="cwui-fieldset">
        <legend />
        <CwFormRow label={isEnglish ? 'Tunnel Mode' : '隧道模式'}>
          <label className="cwui-check"><input id="cw-gpgw-tunnel-mode" type="checkbox" checked={editor.tunnelMode} onChange={(event) => updateEditor(event.target.checked ? { tunnelMode: true } : { tunnelMode: false, remoteUserTunnel: '', satelliteTunnel: '' })} /></label>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Tunnel Interface' : '隧道接口'}>
          <select id="cw-gpgw-tunnel" className="cwui-select" disabled={!editor.tunnelMode} value={editor.remoteUserTunnel} onChange={(event) => updateEditor({ remoteUserTunnel: event.target.value, ...networkBindingForTunnel(event.target.value) })}>
            <option value="">{isEnglish ? 'None' : '无'}</option>
            {tunnelOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </CwFormRow>
            <CwFormRow label={isEnglish ? 'Max User' : '最大用户数'}>
              <input id="cw-gpgw-net-maxuser" className="cwui-input" value={editor.networkMaxUser} disabled={!editor.tunnelMode || !editor.remoteUserTunnel} spellCheck={false} placeholder="1-500" onChange={(event) => updateEditor({ networkMaxUser: event.target.value })} />
            </CwFormRow>
            <CwFormRow label="">
              <label className="cwui-check"><input id="cw-gpgw-net-ipsec" type="checkbox" checked={editor.networkIpsecEnabled} disabled={!editor.tunnelMode || !editor.remoteUserTunnel} onChange={(event) => updateEditor({ networkIpsecEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable IPSec' : '启用 IPSec'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'GlobalProtect IPSec Crypto' : 'GlobalProtect IPSec 加密'}>
              <select id="cw-gpgw-net-crypto" className="cwui-select" disabled={!editor.tunnelMode || !editor.remoteUserTunnel} value={editor.networkGpIpsecCryptoProfile} onChange={(event) => updateEditor({ networkGpIpsecCryptoProfile: event.target.value })}>
                {[...new Set([editor.networkGpIpsecCryptoProfile, ...gpIpsecCryptoProfiles].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label="">
              <label className="cwui-check"><input id="cw-gpgw-net-xauth" type="checkbox" checked={editor.networkThirdPartyEnabled} disabled={!editor.tunnelMode || !editor.remoteUserTunnel} onChange={(event) => updateEditor({ networkThirdPartyEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable X-Auth Support' : '启用 X-Auth 支持'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Group Name' : '组名称'}>
              <input id="cw-gpgw-net-xauth-group" className="cwui-input" value={editor.networkThirdPartyGroupName} disabled={!editor.tunnelMode || !editor.remoteUserTunnel || !editor.networkThirdPartyEnabled} spellCheck={false} onChange={(event) => updateEditor({ networkThirdPartyGroupName: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Group Password' : '组密码'}>
              <input id="cw-gpgw-net-xauth-pass" type="password" className="cwui-input" value={editor.networkThirdPartyGroupPassword} disabled={!editor.tunnelMode || !editor.remoteUserTunnel || !editor.networkThirdPartyEnabled} spellCheck={false} autoComplete="off" placeholder={editor.networkThirdPartyPasswordSet ? (isEnglish ? 'Set (encrypted); leave blank to keep' : '已设置（加密）；留空保持不变') : ''} onChange={(event) => updateEditor({ networkThirdPartyGroupPassword: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Confirm Group Password' : '确认组密码'}>
              <input id="cw-gpgw-net-xauth-pass-confirm" type="password" className="cwui-input" value={xAuthConfirm} disabled={!editor.tunnelMode || !editor.remoteUserTunnel || !editor.networkThirdPartyEnabled} spellCheck={false} autoComplete="off" onChange={(event) => setXAuthConfirm(event.target.value)} />
            </CwFormRow>
            <CwFormRow label="">
              <label className="cwui-check"><input id="cw-gpgw-net-xauth-rekey" type="checkbox" checked={editor.networkThirdPartyRekeyNoAuth} disabled={!editor.tunnelMode || !editor.remoteUserTunnel || !editor.networkThirdPartyEnabled} onChange={(event) => updateEditor({ networkThirdPartyRekeyNoAuth: event.target.checked })} /><span>{isEnglish ? 'Skip Auth on IKE Rekey' : 'IKE 重密钥时跳过认证'}</span></label>
            </CwFormRow>
      </fieldset>
      </>) : null}
      {agentSubTab === 'client' ? (<>
      <div className="cwui-section-title">{isEnglish ? 'Client Settings' : '客户端设置'}</div>
      <div className="cwui-auth-grid-wrap">
        <table className="cwui-auth-grid cwui-gpgw-tunnel-grid">
          <thead>
            <tr>
              <th className="cwui-check-head" />
              <th>{isEnglish ? 'CONFIG NAME' : '配置名称'}</th>
              <th className="cwui-col-source-user">{isEnglish ? 'SOURCE USER' : '源用户'}</th>
              <th className="cwui-col-os">OS</th>
              <th className="cwui-col-dns-servers">{isEnglish ? 'DNS SERVERS' : 'DNS 服务器'}</th>
              <th className="cwui-col-dns-suffixes">{isEnglish ? 'DNS SUFFIXES' : 'DNS 后缀'}</th>
              <th className="cwui-col-ip-pools">{isEnglish ? 'IP POOLS' : 'IP 地址池'}</th>
              <th>{isEnglish ? 'NO DIRECT ACCESS' : '禁止直连本地网络'}</th>
              <th>{isEnglish ? 'CLIENT SETTINGS' : '客户端设置'}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {editor.tunnelConfigRows.length === 0 ? (
              <tr><td colSpan={10} className="cwui-auth-empty" /></tr>
            ) : editor.tunnelConfigRows.map((row, index) => (
              <tr key={`${row.originalName}-${index}`} className={tunnelSelection.includes(index) ? 'is-selected' : undefined}>
                <td className="cwui-check-cell"><input type="checkbox" className="cwui-row-check" checked={tunnelSelection.includes(index)} onChange={(event) => setTunnelSelection((current) => event.target.checked ? [...new Set([...current, index])] : current.filter((item) => item !== index))} /></td>
                <td><input className="cwui-input" value={row.name} spellCheck={false} aria-label={isEnglish ? 'Tunnel config name' : '隧道配置名称'} onChange={(event) => updateTunnelRow(index, { name: event.target.value })} /></td>
                <td className="cwui-col-source-user"><CwTagInput value={row.sourceUser.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(items) => updateTunnelRow(index, { sourceUser: items.join(', ') })} isEnglish={isEnglish} inputId={`cw-gpgw-clientcfg-source-${index}`} placeholder="any" exclusiveAny /></td>
                <td className="cwui-col-os"><CwTagSelect value={row.os.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(items) => updateTunnelRow(index, { os: items.join(', ') })} options={GP_OS_OPTIONS} isEnglish={isEnglish} exclusiveAny inputId={`cw-gpgw-clientcfg-os-${index}`} /></td>
                <td className="cwui-col-dns-servers"><CwTagInput value={row.dnsServer.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(items) => updateTunnelRow(index, { dnsServer: items.join(', ') })} isEnglish={isEnglish} inputId={`cw-gpgw-clientcfg-dns-${index}`} placeholder="8.8.8.8" /></td>
                <td className="cwui-col-dns-suffixes"><CwTagInput value={row.dnsSuffix.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(items) => updateTunnelRow(index, { dnsSuffix: items.join(', ') })} isEnglish={isEnglish} inputId={`cw-gpgw-clientcfg-suffix-${index}`} placeholder="example.com" /></td>
                <td className="cwui-col-ip-pools"><CwTagInput value={row.ipPool.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(items) => updateTunnelRow(index, { ipPool: items.join(', ') })} isEnglish={isEnglish} inputId={`cw-gpgw-clientcfg-ippool-${index}`} placeholder="10.20.0.0/24" /></td>
                <td><input type="checkbox" checked={row.noDirectAccess} aria-label={isEnglish ? 'No direct access' : '禁止直连本地网络'} onChange={(event) => updateTunnelRow(index, { noDirectAccess: event.target.checked })} /></td>
                <td><button type="button" className="cwui-link" onClick={() => { setClientEditor({ index, value: { authOverride: { ...row.authOverride }, sourceRegion: row.sourceRegion, sourceIpAddress: row.sourceIpAddress, retrieveFramedIpAddress: row.retrieveFramedIpAddress, authenticationServerIpPool: row.authenticationServerIpPool, splitAccessRoute: row.splitAccessRoute, splitExcludeAccessRoute: row.splitExcludeAccessRoute, splitIncludeApplications: row.splitIncludeApplications, splitExcludeApplications: row.splitExcludeApplications, splitIncludeDomains: row.splitIncludeDomains, splitExcludeDomains: row.splitExcludeDomains } }); setClientError('') }}>{isEnglish ? 'Edit' : '编辑'}</button></td>
                <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => { updateEditor({ tunnelConfigRows: editor.tunnelConfigRows.filter((_, rowIndex) => rowIndex !== index) }); setTunnelSelection([]) }}><Trash2 size={14} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <CwActionBar actions={[
        { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: addTunnelRow },
        { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: removeTunnelRows, disabled: tunnelSelection.length === 0 }
      ]} />
      </>) : null}
      {agentSubTab === 'ippool' ? (<>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Client IP Pool' : '客户端 IP 地址池'}</legend>
        <CwFormRow label={isEnglish ? 'Client IP Pools' : '客户端 IP 地址池'}>
          <textarea id="cw-gpgw-net-ippools" className="cwui-textarea" value={editor.networkIpPools} spellCheck={false} placeholder="10.20.0.0/24" disabled={!editor.tunnelMode || !editor.remoteUserTunnel} onChange={(event) => updateEditor({ networkIpPools: event.target.value })} />
        </CwFormRow>
      </fieldset>
      </>) : null}
      {agentSubTab === 'network' ? (<>
      <fieldset className="cwui-fieldset" disabled={!editor.tunnelMode || !editor.remoteUserTunnel}>
        <legend>{isEnglish ? 'Network Services' : '网络服务'}</legend>
        <CwFormRow label={isEnglish ? 'Inheritance Source' : '继承来源'}>
          <select id="cw-gpgw-net-client-inherit" className="cwui-select" value={editor.networkClientInheritanceSource} onChange={(event) => updateEditor({ networkClientInheritanceSource: event.target.value })}>
            <option value="">{isEnglish ? 'None' : '无'}</option>
            {interfaces.map((name) => <option key={name} value={name}>{name}</option>)}
            {editor.networkClientInheritanceSource && !interfaces.includes(editor.networkClientInheritanceSource) ? <option value={editor.networkClientInheritanceSource}>{editor.networkClientInheritanceSource}</option> : null}
          </select>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Primary DNS' : '主 DNS'}>
          <input id="cw-gpgw-net-client-dns-primary" className="cwui-input" value={editor.networkClientDnsPrimary} spellCheck={false} onChange={(event) => updateEditor({ networkClientDnsPrimary: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Secondary DNS' : '备用 DNS'}>
          <input id="cw-gpgw-net-client-dns-secondary" className="cwui-input" value={editor.networkClientDnsSecondary} spellCheck={false} onChange={(event) => updateEditor({ networkClientDnsSecondary: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Primary WINS' : '主 WINS'}>
          <input id="cw-gpgw-net-client-wins-primary" className="cwui-input" value={editor.networkClientWinsPrimary} spellCheck={false} onChange={(event) => updateEditor({ networkClientWinsPrimary: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Secondary WINS' : '备用 WINS'}>
          <input id="cw-gpgw-net-client-wins-secondary" className="cwui-input" value={editor.networkClientWinsSecondary} spellCheck={false} onChange={(event) => updateEditor({ networkClientWinsSecondary: event.target.value })} />
        </CwFormRow>
        <CwFormRow label="">
          <label className="cwui-check"><input id="cw-gpgw-net-client-dns-suffix-inherited" type="checkbox" checked={editor.networkClientDnsSuffixInherited} onChange={(event) => updateEditor({ networkClientDnsSuffixInherited: event.target.checked })} /><span>{isEnglish ? 'Inherit DNS Suffixes' : '继承 DNS 后缀'}</span></label>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'DNS Suffix' : 'DNS 后缀'}>
          <textarea id="cw-gpgw-net-client-dns-suffixes" className="cwui-textarea" value={editor.networkClientDnsSuffixes} spellCheck={false} placeholder={isEnglish ? 'hr.mycompany.com, mycompany.com' : 'hr.mycompany.com, mycompany.com'} onChange={(event) => updateEditor({ networkClientDnsSuffixes: event.target.value })} />
        </CwFormRow>
      </fieldset>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'GlobalProtect DHCP' : 'GlobalProtect DHCP'}</legend>
        <CwFormRow label="">
          <label className="cwui-check"><input id="cw-gpgw-dhcp-enable" type="checkbox" checked={editor.gpDhcpEnabled} onChange={(event) => updateEditor({ gpDhcpEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable GP DHCP' : '启用 GP DHCP'}</span></label>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'DHCP Timeout' : 'DHCP 超时'}>
          <input id="cw-gpgw-dhcp-timeout" className="cwui-input" value={editor.gpDhcpTimeout} disabled={!editor.gpDhcpEnabled} spellCheck={false} placeholder="5" onChange={(event) => updateEditor({ gpDhcpTimeout: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'DHCP Retries' : 'DHCP 重试次数'}>
          <input id="cw-gpgw-dhcp-retry" className="cwui-input" value={editor.gpDhcpRetries} disabled={!editor.gpDhcpEnabled} spellCheck={false} placeholder="0" onChange={(event) => updateEditor({ gpDhcpRetries: event.target.value })} />
        </CwFormRow>
      </fieldset>
      </>) : null}
      {agentSubTab === 'connection' ? (<>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Session and Roles' : '会话与角色'}</legend>
        <CwFormRow label={isEnglish ? 'Login Lifetime Unit' : '登录有效期单位'}>
          <select id="cw-gpgw-login-unit" className="cwui-select" value={editor.roleLoginUnit} onChange={(event) => updateEditor({ roleLoginUnit: event.target.value === 'hours' ? 'hours' : event.target.value === 'minutes' ? 'minutes' : 'days' })}>
            <option value="days">{isEnglish ? 'Days' : '天'}</option>
            <option value="hours">{isEnglish ? 'Hours' : '小时'}</option>
            <option value="minutes">{isEnglish ? 'Minutes' : '分钟'}</option>
          </select>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Login Lifetime' : '登录有效期'}>
          <input id="cw-gpgw-login-value" className="cwui-input" value={editor.roleLoginValue} spellCheck={false} placeholder="30" onChange={(event) => updateEditor({ roleLoginValue: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Inactivity Logout (minutes)' : '非活动注销（分钟）'}>
          <input id="cw-gpgw-inactivity-logout" className="cwui-input" value={editor.roleInactivityLogout} spellCheck={false} placeholder="30" onChange={(event) => updateEditor({ roleInactivityLogout: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Lifetime Notify Prior (minutes)' : '到期提前通知（分钟）'}>
          <input id="cw-gpgw-lifetime-prior" className="cwui-input" value={editor.roleLifetimeNotifyPrior} spellCheck={false} placeholder="30" onChange={(event) => updateEditor({ roleLifetimeNotifyPrior: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Lifetime Notify Message' : '到期通知消息'}>
          <input id="cw-gpgw-lifetime-message" className="cwui-input" value={editor.roleLifetimeNotifyMessage} spellCheck={false} maxLength={127} onChange={(event) => updateEditor({ roleLifetimeNotifyMessage: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Inactivity Notify Prior (minutes)' : '非活动提前通知（分钟）'}>
          <input id="cw-gpgw-inactivity-prior" className="cwui-input" value={editor.roleInactivityNotifyPrior} spellCheck={false} placeholder="30" onChange={(event) => updateEditor({ roleInactivityNotifyPrior: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Inactivity Notify Message' : '非活动通知消息'}>
          <input id="cw-gpgw-inactivity-message" className="cwui-input" value={editor.roleInactivityNotifyMessage} spellCheck={false} maxLength={127} onChange={(event) => updateEditor({ roleInactivityNotifyMessage: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Admin Logout Message' : '管理员注销消息'}>
          <input id="cw-gpgw-admin-message" className="cwui-input" value={editor.roleAdminLogoutNotifyMessage} spellCheck={false} maxLength={127} onChange={(event) => updateEditor({ roleAdminLogoutNotifyMessage: event.target.value })} />
        </CwFormRow>
        <CwFormRow label="">
          <label className="cwui-check"><input id="cw-gpgw-admin-notify" type="checkbox" checked={editor.roleAdminLogoutNotify} onChange={(event) => updateEditor({ roleAdminLogoutNotify: event.target.checked })} /><span>{isEnglish ? 'Notify users on admin logout' : '管理员注销时通知用户'}</span></label>
        </CwFormRow>
      </fieldset>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Security Restrictions' : '安全限制'}</legend>
        <CwFormRow label="">
          <label className="cwui-check"><input id="cw-gpgw-disallow-restoration" type="checkbox" checked={editor.disallowAutoRestoration} onChange={(event) => updateEditor({ disallowAutoRestoration: event.target.checked })} /><span>{isEnglish ? 'Disallow automatic restoration of SSL VPN' : '禁止自动恢复 SSL VPN'}</span></label>
        </CwFormRow>
        <CwFormRow label="">
          <label className="cwui-check"><input id="cw-gpgw-source-enforce" type="checkbox" checked={editor.sourceIpEnforcement} onChange={(event) => updateEditor({ sourceIpEnforcement: event.target.checked })} /><span>{isEnglish ? 'Enable source IP enforcement' : '启用源 IP 强制'}</span></label>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Source IP Mode' : '源 IP 模式'}>
          <select id="cw-gpgw-source-choice" className="cwui-select" disabled={!editor.sourceIpEnforcement} value={editor.sourceIpChoice} onChange={(event) => updateEditor({ sourceIpChoice: event.target.value === 'custom' ? 'custom' : 'default' })}>
            <option value="default">{isEnglish ? 'Original source IP' : '原始源 IP'}</option>
            <option value="custom">{isEnglish ? 'Custom netmask' : '自定义掩码'}</option>
          </select>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Source IPv4 Netmask' : '源 IPv4 掩码'}>
          <input id="cw-gpgw-source-v4" className="cwui-input" value={editor.sourceIpv4Netmask} disabled={!editor.sourceIpEnforcement || editor.sourceIpChoice !== 'custom'} spellCheck={false} placeholder="32" onChange={(event) => updateEditor({ sourceIpv4Netmask: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Source IPv6 Netmask' : '源 IPv6 掩码'}>
          <input id="cw-gpgw-source-v6" className="cwui-input" value={editor.sourceIpv6Netmask} disabled={!editor.sourceIpEnforcement || editor.sourceIpChoice !== 'custom'} spellCheck={false} placeholder="128" onChange={(event) => updateEditor({ sourceIpv6Netmask: event.target.value })} />
        </CwFormRow>
      </fieldset>
      </>) : null}
      {agentSubTab === 'video' ? (<>
      <fieldset className="cwui-fieldset" disabled={!editor.tunnelMode || !editor.remoteUserTunnel}>
        <legend>{isEnglish ? 'Video Traffic' : '视频流量'}</legend>
        <CwFormRow label="">
          <label className="cwui-check"><input id="cw-gpgw-net-exclude-video" type="checkbox" checked={editor.networkExcludeVideoTraffic} onChange={(event) => updateEditor({ networkExcludeVideoTraffic: event.target.checked })} /><span>{isEnglish ? 'Exclude video traffic from the tunnel (Windows and macOS only)' : '从隧道中排除视频流量（仅 Windows 和 macOS）'}</span></label>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Applications' : '应用程序'}>
          <CwTagInput
            value={editor.networkExcludeVideoApplications.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)}
            onChange={(items) => updateEditor({ networkExcludeVideoApplications: items.join(', ') })}
            isEnglish={isEnglish}
            disabled={!editor.networkExcludeVideoTraffic}
            placeholder={isEnglish ? 'youtube, netflix' : 'youtube, netflix'}
            inputId="cw-gpgw-net-exclude-video-apps"
          />
        </CwFormRow>
        <div className="cwui-acl-help">{isEnglish ? 'If you do not specify any applications, GlobalProtect excludes all video traffic from the tunnel.' : '如果未指定任何应用程序，GlobalProtect 将从隧道中排除所有视频流量。'}</div>
      </fieldset>
      </>) : null}
      {agentSubTab === 'hip' ? (<>
      <div className="cwui-section-title">{isEnglish ? 'HIP Notifications' : 'HIP 通知'}</div>
      {editor.hipNotifications.length === 0 ? (
        <div className="cwui-acl-help">{isEnglish ? 'No HIP notifications configured. Add one to select a HIP profile and optional messages.' : '尚未配置 HIP 通知；添加后可选择 HIP 配置文件并设置通知消息。'}</div>
      ) : editor.hipNotifications.map((row, index) => (
        <fieldset className="cwui-fieldset" key={row.key}>
          <legend>{isEnglish ? `HIP Notification ${index + 1}` : `HIP 通知 ${index + 1}`}</legend>
          <CwFormRow label={isEnglish ? 'HIP Profile' : 'HIP 配置文件'}>
            <select id={`cw-gpgw-hip-name-${index}`} className="cwui-select" value={row.name} onChange={(event) => updateHipRow(row.key, { name: event.target.value })}>
              <option value="">{isEnglish ? 'Select a HIP profile...' : '请选择 HIP 配置文件...'}</option>
              {hipProfiles.map((name) => <option key={name} value={name}>{name}</option>)}
              {row.name && !hipProfiles.includes(row.name) ? <option value={row.name}>{row.name}</option> : null}
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Match Notification Style' : '匹配通知显示方式'}>
            <select id={`cw-gpgw-hip-match-style-${index}`} className="cwui-select" value={row.matchShowAs} onChange={(event) => updateHipRow(row.key, { matchShowAs: event.target.value === 'pop-up-message' ? 'pop-up-message' : 'system-tray-balloon' })}>
              <option value="system-tray-balloon">{isEnglish ? 'System Tray Balloon' : '系统托盘气泡'}</option>
              <option value="pop-up-message">{isEnglish ? 'Pop-up Message' : '弹出消息'}</option>
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Not Match Notification Style' : '不匹配通知显示方式'}>
            <select id={`cw-gpgw-hip-notmatch-style-${index}`} className="cwui-select" value={row.notMatchShowAs} onChange={(event) => updateHipRow(row.key, { notMatchShowAs: event.target.value === 'pop-up-message' ? 'pop-up-message' : 'system-tray-balloon' })}>
              <option value="system-tray-balloon">{isEnglish ? 'System Tray Balloon' : '系统托盘气泡'}</option>
              <option value="pop-up-message">{isEnglish ? 'Pop-up Message' : '弹出消息'}</option>
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Match Notification Message' : '匹配通知消息'}>
            <input id={`cw-gpgw-hip-match-msg-${index}`} className="cwui-input" value={row.matchMessage} maxLength={10239} spellCheck={false} onChange={(event) => updateHipRow(row.key, { matchMessage: event.target.value })} />
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Not Match Notification Message' : '不匹配通知消息'}>
            <input id={`cw-gpgw-hip-notmatch-msg-${index}`} className="cwui-input" value={row.notMatchMessage} maxLength={10239} spellCheck={false} onChange={(event) => updateHipRow(row.key, { notMatchMessage: event.target.value })} />
          </CwFormRow>
          <CwFormRow label="">
            <label className="cwui-check"><input id={`cw-gpgw-hip-include-${index}`} type="checkbox" checked={row.matchIncludeAppList} onChange={(event) => updateHipRow(row.key, { matchIncludeAppList: event.target.checked })} /><span>{isEnglish ? 'Include mobile app list in match notification' : '匹配通知中包含移动应用列表'}</span></label>
          </CwFormRow>
          <CwFormRow label="">
            <button type="button" className="cwui-btn" onClick={() => removeHipRow(row.key)}>{isEnglish ? 'Remove HIP Notification' : '移除 HIP 通知'}</button>
          </CwFormRow>
        </fieldset>
      ))}
      <div className="cwui-gpgw-hip-actions">
        <button type="button" className="cwui-btn" onClick={addHipRow}>{isEnglish ? 'Add HIP Notification' : '添加 HIP 通知'}</button>
      </div>
      {hipProfiles.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No HIP profiles were found. Create one under Objects > GlobalProtect > HIP Profiles first.' : '尚未找到 HIP 配置文件；请先在 对象 > GlobalProtect > HIP 配置文件 创建。'}</div> : null}
      </>) : null}
    </>
  ) : null

  const satellitePanel = editor ? (
    <>
      <div className="cwui-dialog-tabs" role="tablist">
        {SATELLITE_TABS.map((tab) => (
          <button key={tab.key} type="button" role="tab" aria-selected={satelliteSubTab === tab.key} className={`cwui-dialog-tab ${satelliteSubTab === tab.key ? 'is-active' : ''}`} onClick={() => setSatelliteSubTab(tab.key)}>{isEnglish ? tab.en : tab.zh}</button>
        ))}
      </div>
      {satelliteSubTab === 'tunnel' ? (
        <>
        <CwFormRow label="">
          <label className="cwui-check"><input id="cw-gpgw-satellite-config-enabled" type="checkbox" checked={Boolean(editor.satelliteTunnel)} disabled={!editor.tunnelMode || tunnelOptions.length === 0} onChange={(event) => { if (event.target.checked) { const first = tunnelOptions[0] ?? ''; if (first) updateEditor({ satelliteTunnel: first, ...siteClientForTunnel(first) }) } else { updateEditor({ satelliteTunnel: '' }) } }} /><span>{isEnglish ? 'Tunnel Configuration' : '隧道配置'}</span></label>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Tunnel Interface' : '隧道接口'}>
          <select id="cw-gpgw-satellite-tunnel" className="cwui-select" disabled={!editor.tunnelMode} value={editor.satelliteTunnel} onChange={(event) => updateEditor({ satelliteTunnel: event.target.value, ...siteClientForTunnel(event.target.value) })}>
            <option value="">{isEnglish ? 'None' : '无'}</option>
            {tunnelOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </CwFormRow>
          <fieldset className="cwui-fieldset" disabled={!editor.tunnelMode || !editor.satelliteTunnel}>
            <legend />
        <CwFormRow label={isEnglish ? 'Configuration Refresh Interval (hours)' : '配置刷新间隔（小时）'}>
          <input id="cw-gpgw-site-refresh" className="cwui-input" value={editor.siteConfigRefresh} spellCheck={false} onChange={(event) => updateEditor({ siteConfigRefresh: event.target.value })} />
        </CwFormRow>
        <CwFormRow label="">
          <div className="cwui-check-row">
            <label className="cwui-check"><input id="cw-gpgw-site-antireplay" type="checkbox" checked={editor.siteAntiReplay} onChange={(event) => updateEditor({ siteAntiReplay: event.target.checked })} /><span>{isEnglish ? 'Replay attack detection' : '重放攻击检测'}</span></label>
            <label className="cwui-check"><input id="cw-gpgw-site-copytos" type="checkbox" checked={editor.siteCopyTos} onChange={(event) => updateEditor({ siteCopyTos: event.target.checked })} /><span>{isEnglish ? 'Copy TOS' : '复制 TOS'}</span></label>
            <label className="cwui-check"><input id="cw-gpgw-site-monitor-enabled" type="checkbox" checked={editor.siteTunnelMonitorEnabled} onChange={(event) => updateEditor({ siteTunnelMonitorEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable Tunnel Monitoring' : '启用隧道监控'}</span></label>
          </div>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Tunnel Monitor IPv4 Destination' : '隧道监控 IPv4 目标'}>
          <input id="cw-gpgw-site-monitor-v4" className="cwui-input" value={editor.siteTunnelMonitorDestination} disabled={!editor.siteTunnelMonitorEnabled} spellCheck={false} onChange={(event) => updateEditor({ siteTunnelMonitorDestination: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Tunnel Monitor IPv6 Destination' : '隧道监控 IPv6 目标'}>
          <input id="cw-gpgw-site-monitor-v6" className="cwui-input" value={editor.siteTunnelMonitorDestination6} disabled={!editor.siteTunnelMonitorEnabled} spellCheck={false} onChange={(event) => updateEditor({ siteTunnelMonitorDestination6: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Tunnel Monitor Profile' : '隧道监控配置文件'}>
          <select id="cw-gpgw-site-monitor-profile" className="cwui-select" disabled={!editor.siteTunnelMonitorEnabled} value={editor.siteTunnelMonitorProfile} onChange={(event) => updateEditor({ siteTunnelMonitorProfile: event.target.value })}>
            <option value="">{isEnglish ? 'None' : '无'}</option>
            {tunnelMonitorProfiles.map((name) => <option key={name} value={name}>{name}</option>)}
            {editor.siteTunnelMonitorProfile && !tunnelMonitorProfiles.includes(editor.siteTunnelMonitorProfile) ? <option value={editor.siteTunnelMonitorProfile}>{editor.siteTunnelMonitorProfile}</option> : null}
          </select>
        </CwFormRow>
        <fieldset className="cwui-fieldset">
          <legend>{isEnglish ? 'Crypto Profiles' : '加密配置'}</legend>
          <CwFormRow label={isEnglish ? 'IPSec Crypto Profile' : 'IPSec 加密配置文件'}>
            <select id="cw-gpgw-site-crypto" className="cwui-select" value={editor.siteIpsecCryptoProfile} onChange={(event) => updateEditor({ siteIpsecCryptoProfile: event.target.value })}>
              {[...new Set([editor.siteIpsecCryptoProfile, ...ipsecCryptoProfiles].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </CwFormRow>
        </fieldset>
          </fieldset>
        </>
      ) : null}
      {satelliteSubTab === 'network' ? (
        <fieldset className="cwui-fieldset" disabled={!editor.tunnelMode || !editor.satelliteTunnel}>
          <legend />
        <CwFormRow label={isEnglish ? 'IP Pools' : 'IP 地址池'}>
          <textarea id="cw-gpgw-site-ippools" className="cwui-textarea" value={editor.siteIpPools} spellCheck={false} placeholder="10.20.30.0/24" onChange={(event) => updateEditor({ siteIpPools: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Inheritance Source' : '继承源'}>
          <select id="cw-gpgw-site-inheritance" className="cwui-select" value={editor.siteInheritanceSource} onChange={(event) => updateEditor({ siteInheritanceSource: event.target.value })}>
            <option value="">{isEnglish ? 'None' : '无'}</option>
            {interfaces.map((name) => <option key={name} value={name}>{name}</option>)}
            {editor.siteInheritanceSource && !interfaces.includes(editor.siteInheritanceSource) ? <option value={editor.siteInheritanceSource}>{editor.siteInheritanceSource}</option> : null}
          </select>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Primary DNS' : '主 DNS'}>
          <input id="cw-gpgw-site-dns-primary" className="cwui-input" value={editor.siteDnsPrimary} spellCheck={false} onChange={(event) => updateEditor({ siteDnsPrimary: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Secondary DNS' : '备用 DNS'}>
          <input id="cw-gpgw-site-dns-secondary" className="cwui-input" value={editor.siteDnsSecondary} spellCheck={false} onChange={(event) => updateEditor({ siteDnsSecondary: event.target.value })} />
        </CwFormRow>
        <CwFormRow label="">
          <label className="cwui-check"><input id="cw-gpgw-site-dns-suffix-inherited" type="checkbox" checked={editor.siteDnsSuffixInherited} onChange={(event) => updateEditor({ siteDnsSuffixInherited: event.target.checked })} /><span>{isEnglish ? 'Inherit DNS Suffixes' : '继承 DNS 后缀'}</span></label>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'DNS Suffixes' : 'DNS 后缀'}>
          <textarea id="cw-gpgw-site-dns-suffixes" className="cwui-textarea" value={editor.siteDnsSuffixes} spellCheck={false} placeholder="example.com" onChange={(event) => updateEditor({ siteDnsSuffixes: event.target.value })} />
        </CwFormRow>
        </fieldset>
      ) : null}
      {satelliteSubTab === 'route' ? (
        <fieldset className="cwui-fieldset" disabled={!editor.tunnelMode || !editor.satelliteTunnel}>
          <legend />
        <CwFormRow label={isEnglish ? 'Split Tunnel Access Routes' : '拆分隧道访问路由'}>
          <textarea id="cw-gpgw-site-split" className="cwui-textarea" value={editor.siteSplitRoutes} spellCheck={false} placeholder="172.16.1.0/24" onChange={(event) => updateEditor({ siteSplitRoutes: event.target.value })} />
        </CwFormRow>
        <CwFormRow label="">
          <label className="cwui-check"><input id="cw-gpgw-site-accept-routes" type="checkbox" checked={editor.siteAcceptPublishedRoutes} onChange={(event) => updateEditor({ siteAcceptPublishedRoutes: event.target.checked })} /><span>{isEnglish ? 'Accept Published Routes' : '接受发布的路由'}</span></label>
        </CwFormRow>
        {editor.siteAcceptPublishedRoutes ? (
          <CwFormRow label={isEnglish ? 'Permitted Subnets' : '允许的子网'}>
            <textarea id="cw-gpgw-site-valid-networks" className="cwui-textarea" value={editor.siteValidNetworks} spellCheck={false} placeholder="10.0.0.0/8" onChange={(event) => updateEditor({ siteValidNetworks: event.target.value })} />
          </CwFormRow>
        ) : null}
        </fieldset>
      ) : null}
    </>
  ) : null

  const placeholderTab = (tab: GatewayTab): JSX.Element => {
    const item = TABS.find((entry) => entry.key === tab)
    return (
      <div className="cwui-vtab-placeholder">
        {isEnglish
          ? `The ${item?.en ?? ''} tab has not been migrated to the classic WebUI layout yet. Existing values are preserved when saving.`
          : `“${item?.zh ?? ''}”页签尚未迁移到经典 WebUI 布局；保存时会保留已有配置。`}
      </div>
    )
  }

  return (
    <div className="cwui-page cwui-gpgw-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：GlobalProtect 网关编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load GlobalProtect gateways: ' : 'GlobalProtect 网关读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'GlobalProtect Gateway Configuration' : 'GlobalProtect 网关配置'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={870}
        >
          <div className="cwui-gpportal-dialog">
            <div className="cwui-vtabs">
              <div className="cwui-vtab-list" role="tablist">
                {TABS.map((tab) => (
                  <button key={tab.key} type="button" role="tab" aria-selected={activeTab === tab.key} className={`cwui-vtab ${activeTab === tab.key ? 'is-active' : ''}`} onClick={() => { setActiveTab(tab.key); setTunnelSelection([]); if (tab.key === 'agent') setAgentSubTab('tunnel'); if (tab.key === 'satellite') setSatelliteSubTab('tunnel') }}>{isEnglish ? tab.en : tab.zh}</button>
                ))}
              </div>
              <div className="cwui-vtab-content">
                {activeTab === 'general' ? <div className="cwui-form">{generalTab}</div> : null}
                {activeTab === 'authentication' ? <div className="cwui-form">{authenticationTab}</div> : null}
                {activeTab === 'agent' ? <div className="cwui-form">{agentPanel}</div> : null}
                {activeTab === 'satellite' ? <div className="cwui-form">{satellitePanel}</div> : null}
                {formError ? <div className="cwui-form-error">{formError}</div> : null}
              </div>
            </div>
          </div>
        </CwDialog>
      ) : null}
      {clientEditor ? (
        <CwDialog
          title={isEnglish ? 'Client Settings' : '客户端设置'}
          isEnglish={isEnglish}
          width={560}
          onCancel={() => { setClientEditor(null); setClientError('') }}
          onConfirm={() => {
            const error = validateClientSettingsDialog(clientEditor.value, isEnglish, regionOptions)
            if (error) { setClientError(error); return }
            updateTunnelRow(clientEditor.index, {
              authOverride: clientEditor.value.authOverride,
              sourceRegion: clientEditor.value.sourceRegion,
              sourceIpAddress: clientEditor.value.sourceIpAddress,
              retrieveFramedIpAddress: clientEditor.value.retrieveFramedIpAddress,
              authenticationServerIpPool: clientEditor.value.authenticationServerIpPool,
              splitAccessRoute: clientEditor.value.splitAccessRoute,
              splitExcludeAccessRoute: clientEditor.value.splitExcludeAccessRoute,
              splitIncludeApplications: clientEditor.value.splitIncludeApplications,
              splitExcludeApplications: clientEditor.value.splitExcludeApplications,
              splitIncludeDomains: clientEditor.value.splitIncludeDomains,
              splitExcludeDomains: clientEditor.value.splitExcludeDomains
            })
            setClientEditor(null)
            setClientError('')
          }}
        >
          <div className="cwui-form">
            <div className="cwui-section-title">{isEnglish ? 'Authentication Override' : '认证覆盖'}</div>
            <CwFormRow label={isEnglish ? 'Generate Cookie' : '生成 Cookie'}>
              <label className="cwui-check"><input id="cw-gpgw-auth-generate" type="checkbox" checked={clientEditor.value.authOverride.generateCookie} onChange={(event) => setClientEditor({ ...clientEditor, value: { ...clientEditor.value, authOverride: { ...clientEditor.value.authOverride, generateCookie: event.target.checked } } })} /><span>{isEnglish ? 'Generate cookie for authentication override' : '生成认证覆盖 Cookie'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Accept Cookie' : '接受 Cookie'}>
              <label className="cwui-check"><input id="cw-gpgw-auth-accept" type="checkbox" checked={clientEditor.value.authOverride.acceptCookie} onChange={(event) => setClientEditor({ ...clientEditor, value: { ...clientEditor.value, authOverride: { ...clientEditor.value.authOverride, acceptCookie: event.target.checked } } })} /><span>{isEnglish ? 'Accept cookie for authentication override' : '接受认证覆盖 Cookie'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Cookie Lifetime' : 'Cookie 生命周期'}>
              <input id="cw-gpgw-auth-lifetime" className="cwui-input" value={clientEditor.value.authOverride.cookieLifetime} disabled={!clientEditor.value.authOverride.acceptCookie} inputMode="numeric" spellCheck={false} placeholder="24" onChange={(event) => setClientEditor({ ...clientEditor, value: { ...clientEditor.value, authOverride: { ...clientEditor.value.authOverride, cookieLifetime: event.target.value.replace(/[^\d]/g, '') } } })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Cookie Lifetime Unit' : 'Cookie 生命周期单位'}>
              <select id="cw-gpgw-auth-unit" className="cwui-select" value={clientEditor.value.authOverride.cookieLifetimeUnit} disabled={!clientEditor.value.authOverride.acceptCookie} onChange={(event) => setClientEditor({ ...clientEditor, value: { ...clientEditor.value, authOverride: { ...clientEditor.value.authOverride, cookieLifetimeUnit: event.target.value as GpAuthOverrideValues['cookieLifetimeUnit'] } } })}>
                <option value="hours">{isEnglish ? 'Hours' : '小时'}</option>
                <option value="days">{isEnglish ? 'Days' : '天'}</option>
                <option value="minutes">{isEnglish ? 'Minutes' : '分钟'}</option>
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Certificate to Encrypt/Decrypt Cookie' : 'Cookie 加解密证书'}>
              <input id="cw-gpgw-auth-cert" className="cwui-input" value={clientEditor.value.authOverride.certificate} spellCheck={false} onChange={(event) => setClientEditor({ ...clientEditor, value: { ...clientEditor.value, authOverride: { ...clientEditor.value.authOverride, certificate: event.target.value } } })} />
            </CwFormRow>
            <div className="cwui-section-title">{isEnglish ? 'Source Address' : '源地址'}</div>
            <CwFormRow label={isEnglish ? 'Regions' : '区域'}>
              <CwTagInput value={clientEditor.value.sourceRegion.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(items) => setClientEditor({ ...clientEditor, value: { ...clientEditor.value, sourceRegion: items.join(", ") } })} suggestions={regionOptions} isEnglish={isEnglish} inputId="cw-gpgw-client-source-region" placeholder={isEnglish ? "Add a region and press Enter..." : "输入区域后按 Enter..."} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'IP Addresses' : 'IP 地址'}>
              <CwTagInput value={clientEditor.value.sourceIpAddress.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(items) => setClientEditor({ ...clientEditor, value: { ...clientEditor.value, sourceIpAddress: items.join(", ") } })} isEnglish={isEnglish} inputId="cw-gpgw-client-source-ip" placeholder="10.20.0.0/24" />
            </CwFormRow>
            <CwFormRow label="" >
              <label className="cwui-check"><input id="cw-gpgw-client-retrieve-framed" type="checkbox" checked={clientEditor.value.retrieveFramedIpAddress} onChange={(event) => setClientEditor({ ...clientEditor, value: { ...clientEditor.value, retrieveFramedIpAddress: event.target.checked } })} /><span>{isEnglish ? 'Retrieve Framed IP Address' : '获取 Framed IP 地址'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Authentication Server IP Pool' : '认证服务器 IP 地址池'}>
              <input id="cw-gpgw-client-auth-pool" className="cwui-input" value={clientEditor.value.authenticationServerIpPool} spellCheck={false} onChange={(event) => setClientEditor({ ...clientEditor, value: { ...clientEditor.value, authenticationServerIpPool: event.target.value } })} />
            </CwFormRow>
            <div className="cwui-section-title">{isEnglish ? 'Split Tunneling' : '拆分隧道'}</div>
            <CwFormRow label={isEnglish ? 'Access Route' : '访问路由'}>
              <input id="cw-gpgw-client-split-access" className="cwui-input" value={clientEditor.value.splitAccessRoute} spellCheck={false} onChange={(event) => setClientEditor({ ...clientEditor, value: { ...clientEditor.value, splitAccessRoute: event.target.value } })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Exclude Access Route' : '排除访问路由'}>
              <input id="cw-gpgw-client-split-exclude" className="cwui-input" value={clientEditor.value.splitExcludeAccessRoute} spellCheck={false} onChange={(event) => setClientEditor({ ...clientEditor, value: { ...clientEditor.value, splitExcludeAccessRoute: event.target.value } })} />
            </CwFormRow>
            <div className="cwui-section-title">{isEnglish ? 'Split Tunneling Applications and Domains' : '拆分隧道应用与域名'}</div>
            <CwFormRow label={isEnglish ? 'Include Applications' : '包含应用'}>
              <input id="cw-gpgw-client-split-include-apps" className="cwui-input" value={clientEditor.value.splitIncludeApplications} spellCheck={false} onChange={(event) => setClientEditor({ ...clientEditor, value: { ...clientEditor.value, splitIncludeApplications: event.target.value } })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Exclude Applications' : '排除应用'}>
              <input id="cw-gpgw-client-split-exclude-apps" className="cwui-input" value={clientEditor.value.splitExcludeApplications} spellCheck={false} onChange={(event) => setClientEditor({ ...clientEditor, value: { ...clientEditor.value, splitExcludeApplications: event.target.value } })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Include Domains' : '包含域名'}>
              <input id="cw-gpgw-client-split-include-domains" className="cwui-input" value={clientEditor.value.splitIncludeDomains} spellCheck={false} onChange={(event) => setClientEditor({ ...clientEditor, value: { ...clientEditor.value, splitIncludeDomains: event.target.value } })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Exclude Domains' : '排除域名'}>
              <input id="cw-gpgw-client-split-exclude-domains" className="cwui-input" value={clientEditor.value.splitExcludeDomains} spellCheck={false} onChange={(event) => setClientEditor({ ...clientEditor, value: { ...clientEditor.value, splitExcludeDomains: event.target.value } })} />
            </CwFormRow>
            {clientError ? <div className="cwui-form-error">{clientError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
