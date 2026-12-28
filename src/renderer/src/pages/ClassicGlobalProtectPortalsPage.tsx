import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CircleMinus,
  CirclePlus,
  Copy,
  FileDown,
  Ticket,
  X
} from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  escapeXmlText,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { useSharedLogForwardingProfiles } from '../lib/logForwardingProfiles'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import {
  applyEditor,
  clientConfigCount,
  defaultEditor,
  readEditor,
  validLocalIp,
  validName,
  nextPortalRowKey,
  validatePortalClientConfig,
  validatePortalClientless,
  validatePortalCustomChecks,
  validatePortalSatellite,
  type PortalEditor,
  type ClientlessAppMappingRow,
  type ClientlessProxyRow,
  type ClientlessCryptoState,
  type PortalClientConfigRow,
  type PortalCustomCheckRow,
  type SatelliteConfigRow,
  type SatelliteGatewayRow
} from './GlobalProtectPortalsPage'
import {
  GP_OS_OPTIONS,
  collectGpInterfaceAddresses,
  collectGpInterfaceNames,
  gpEntryNames,
  type GpClientAuthRow
} from './gpShared'
import { GpClientConfigDetailDialog } from './classic/GpClientConfigDialogs'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar,
  CwTagInput
} from './classic/CwKit'
import './classic/cwui.css'
import './ClassicGlobalProtectAgent.css'
import './ClassicGlobalProtect.css'

const DEVICE_NAME = 'localhost.localdomain'
type PortalTab = 'general' | 'authentication' | 'data' | 'agent' | 'clientless' | 'satellite'
type ClientlessTab = 'general' | 'applications' | 'crypto' | 'proxy' | 'advanced'
const CLIENTLESS_TABS: Array<{ key: ClientlessTab; en: string; zh: string }> = [
  { key: 'general', en: 'General', zh: '常规' },
  { key: 'applications', en: 'Applications', zh: '应用程序' },
  { key: 'crypto', en: 'Crypto Settings', zh: '加密设置' },
  { key: 'proxy', en: 'Proxy', zh: '代理' },
  { key: 'advanced', en: 'Advanced Settings', zh: '高级设置' }
]

const IP_FAMILIES = [
  { value: 'ipv4', en: 'IPv4 Only', zh: '仅 IPv4' },
  { value: 'ipv6', en: 'IPv6 Only', zh: '仅 IPv6' },
  { value: 'ipv4_ipv6', en: 'IPv4 and IPv6', zh: 'IPv4 与 IPv6' }
]
const TABS: Array<{ key: PortalTab; en: string; zh: string }> = [
  { key: 'general', en: 'General', zh: '常规' },
  { key: 'authentication', en: 'Authentication', zh: '认证' },
  { key: 'data', en: 'Portal Data Collection', zh: '门户数据收集' },
  { key: 'agent', en: 'Agent', zh: 'Agent' },
  { key: 'clientless', en: 'Clientless VPN', zh: '无客户端 VPN' },
  { key: 'satellite', en: 'Satellite', zh: '卫星' }
]

function emptyAuthRow(authProfiles: string[]): GpClientAuthRow {
  return {
    originalName: '',
    name: '',
    os: 'Any',
    authProfile: authProfiles[0] ?? '',
    autoRetrievePasscode: false,
    useDefaultBrowser: false,
    credentialOrCert: 'no',
    usernameLabel: '',
    passwordLabel: '',
    authMessage: '',
    entry: null
  }
}

function pageOptions(current: string): Array<{ value: string; label: string }> {
  const values = new Set<string>([''])
  if (current && current !== 'factory-default') values.add(current)
  return [...values].map((value) => ({ value, label: value || 'factory-default' }))
}

function extractTicket(raw: string): string {
  const result = parseConfigResponse(raw, [])
  const text = result?.text.trim() || raw
  return text.match(/[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}/)?.[0] ?? ''
}

export function ClassicGlobalProtectPortalsPage(): JSX.Element {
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
      { key: 'global-protect-portal' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/global-protect/global-protect-portal`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<string[]>([])
  const [interfaceAddresses, setInterfaceAddresses] = useState<string[]>([])
  const [sslProfiles, setSslProfiles] = useState<string[]>([])
  const [authProfiles, setAuthProfiles] = useState<string[]>([])
  const [zones, setZones] = useState<string[]>([])
  const [dnsProxies, setDnsProxies] = useState<string[]>([])
  const [certificates, setCertificates] = useState<string[]>([])
  const [welcomePages, setWelcomePages] = useState<string[]>([])
  const [certificateProfiles, setCertificateProfiles] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<PortalEditor | null>(null)
  const [clientConfigDetail, setClientConfigDetail] = useState<{ row: PortalClientConfigRow; isNew: boolean } | null>(null)
  const [agentConfigSelection, setAgentConfigSelection] = useState<string[]>([])
  const [agentRootCaSelection, setAgentRootCaSelection] = useState<string[]>([])
  const [agentOverrideConfirm, setAgentOverrideConfirm] = useState('')
  const [activeTab, setActiveTab] = useState<PortalTab>('general')
  const [dataCheckTab, setDataCheckTab] = useState<'mac' | 'windows'>('mac')
  const [clientlessSubTab, setClientlessSubTab] = useState<ClientlessTab>('general')
  const [clientlessAppSelection, setClientlessAppSelection] = useState<string[]>([])
  const [clientlessAppEditor, setClientlessAppEditor] = useState<{ key: string; isNew: boolean; draft: ClientlessAppMappingRow } | null>(null)
  const [clientlessProxySelection, setClientlessProxySelection] = useState<string[]>([])
  const [clientlessProxyEditor, setClientlessProxyEditor] = useState<{ key: string; isNew: boolean; draft: ClientlessProxyRow } | null>(null)
  const [clientlessEditorError, setClientlessEditorError] = useState('')
  const [satelliteSelection, setSatelliteSelection] = useState<string[]>([])
  const [satelliteRootCaSelection, setSatelliteRootCaSelection] = useState<string[]>([])
  const [satelliteDialogKey, setSatelliteDialogKey] = useState<string | null>(null)
  const [satelliteBackup, setSatelliteBackup] = useState<SatelliteConfigRow[] | null>(null)
  const [authSelection, setAuthSelection] = useState<number[]>([])
  const [authEditor, setAuthEditor] = useState<{ index: number | null; row: GpClientAuthRow } | null>(null)
  const [authError, setAuthError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [ticket, setTicket] = useState<{ portal: string; request1: string; request2: string; duration: string; value: string; error: string; loading: boolean } | null>(null)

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
        const [result, ifaceResult, sslResult, authResult, zoneResult, sharedDnsResult, vsysDnsResult, certificateResult, certificateProfileResult, welcomeResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/interface` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/ssl-tls-service-profile' })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/authentication-profile' })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/vsys/entry[@name='${vsysName}']/zone` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/dns-proxy` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/vsys/entry[@name='${vsysName}']/dns-proxy` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/certificate' })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/certificate-profile' })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/response-page/global-protect-portal-custom-welcome-page' })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const ifaceSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }]
        const ifaceNode = parseConfigResponse(ifaceResult.raw, ifaceSteps)
        setInterfaces(collectGpInterfaceNames(ifaceNode))
        setInterfaceAddresses(collectGpInterfaceAddresses(ifaceNode))
        setSslProfiles(gpEntryNames(parseConfigResponse(sslResult.raw, [{ key: 'shared' }, { key: 'ssl-tls-service-profile' }])))
        setAuthProfiles(gpEntryNames(parseConfigResponse(authResult.raw, [{ key: 'shared' }, { key: 'authentication-profile' }])))
        const zoneSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'zone' }]
        const sharedDnsSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'dns-proxy' }]
        const vsysDnsSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'dns-proxy' }]
        setZones(gpEntryNames(parseConfigResponse(zoneResult.raw, zoneSteps)))
        setDnsProxies([...new Set([
          ...gpEntryNames(parseConfigResponse(sharedDnsResult.raw, sharedDnsSteps)),
          ...gpEntryNames(parseConfigResponse(vsysDnsResult.raw, vsysDnsSteps))
        ])].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
        setCertificates(gpEntryNames(parseConfigResponse(certificateResult.raw, [{ key: 'shared' }, { key: 'certificate' }])))
        setCertificateProfiles(gpEntryNames(parseConfigResponse(certificateProfileResult.raw, [{ key: 'shared' }, { key: 'certificate-profile' }])))
        setWelcomePages(gpEntryNames(parseConfigResponse(welcomeResult.raw, [{ key: 'shared' }, { key: 'response-page' }, { key: 'global-protect-portal-custom-welcome-page' }])))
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
      return { entry, name, data: readEditor(entry), clientConfigs: clientConfigCount(entry) }
    }).filter(({ name, data }) => {
      if (!needle) return true
      return [name, data.localInterface, data.localIp, data.sslProfile, data.certProfile, ...data.clientAuthRows.map((row) => `${row.name} ${row.authProfile}`)].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const selectedEntries = useMemo(() => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')), [entries, selectedKeys])
  const hasSelection = selectedEntries.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultEditor(), entry: null })
    setDataCheckTab('mac')
    setClientlessSubTab('general')
    setClientlessAppSelection([])
    setClientlessAppEditor(null)
    setClientlessProxySelection([])
    setClientlessProxyEditor(null)
    setClientlessEditorError('')
    setSatelliteSelection([])
    setSatelliteRootCaSelection([])
    setSatelliteDialogKey(null)
    setSatelliteBackup(null)
    setActiveTab('general')
    setAuthSelection([])
    setAuthEditor(null)
    setClientConfigDetail(null)
    setAgentConfigSelection([])
    setAgentRootCaSelection([])
    setAgentOverrideConfirm('')
    setFormError('')
    setDirty(false)
  }
  const openEdit = (entry: XmlElement): void => {
    setDataCheckTab('mac')
    setClientlessSubTab('general')
    setClientlessAppSelection([])
    setClientlessAppEditor(null)
    setClientlessProxySelection([])
    setClientlessProxyEditor(null)
    setClientlessEditorError('')
    setSatelliteSelection([])
    setSatelliteRootCaSelection([])
    setSatelliteDialogKey(null)
    setSatelliteBackup(null)
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, ...readEditor(entry), entry: cloneElement(entry) })
    setActiveTab('general')
    setAuthSelection([])
    setAuthEditor(null)
    setClientConfigDetail(null)
    setAgentConfigSelection([])
    setAgentRootCaSelection([])
    setAgentOverrideConfirm('')
    setFormError('')
    setDirty(false)
  }
  const openTicket = (): void => {
    const selected = selectedEntries[0]
    if (!selected) return
    setTicket({ portal: selected.attributes.name ?? '', request1: '', request2: '', duration: '', value: '', error: '', loading: false })
  }

  const updateTicket = (patch: Partial<NonNullable<typeof ticket>>): void => {
    setTicket((current) => current ? { ...current, ...patch } : current)
  }

  const generateTicket = async (): Promise<void> => {
    if (!ticket || ticket.loading) return
    const request1 = ticket.request1.trim().toUpperCase()
    const request2 = ticket.request2.trim().toUpperCase()
    const duration = ticket.duration.trim()
    if (!/^[0-9A-F]{4}$/.test(request1) || !/^[0-9A-F]{4}$/.test(request2)) {
      updateTicket({ error: isEnglish ? 'Request values must each be four hexadecimal digits (0-9A-F).' : '请求值必须各为四位十六进制字符（0-9A-F）。' })
      return
    }
    if (!/^\d+$/.test(duration) || Number(duration) < 1) {
      updateTicket({ error: isEnglish ? 'Enter a positive duration in minutes.' : '请输入正数的有效分钟数。' })
      return
    }
    updateTicket({ loading: true, error: '' })
    try {
      const command = `<request><global-protect-portal><ticket><portal>${escapeXmlText(ticket.portal)}</portal><duration>${escapeXmlText(duration)}</duration><request>${request1}-${request2}</request></ticket></global-protect-portal></request>`
      const result = await unwrap(window.pa.executeRawApi({ action: 'op', command, vsys: (session.vsys ?? '').trim() || 'vsys1' }))
      const value = extractTicket(result.raw)
      updateTicket({ loading: false, value, error: value ? '' : (isEnglish ? 'The device did not return a ticket.' : '设备未返回票据。') })
    } catch (ticketError) {
      updateTicket({ loading: false, error: messageOf(ticketError) })
    }
  }

  const updateEditor = (patch: Partial<PortalEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this GlobalProtect portal will be lost on close.' : '当前 GlobalProtect 门户的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setClientConfigDetail(null)
    setDirty(false)
    setFormError('')
  }

  const openAuthCreate = (): void => {
    setAuthEditor({ index: null, row: emptyAuthRow(authProfiles) })
    setAuthError('')
  }
  const openAuthEdit = (index: number): void => {
    if (!editor) return
    const row = editor.clientAuthRows[index]
    setAuthEditor({ index, row: { ...row, entry: row.entry ? cloneElement(row.entry) : null } })
    setAuthError('')
  }
  const cloneAuth = (): void => {
    if (!editor || authSelection.length !== 1) return
    const source = editor.clientAuthRows[authSelection[0]]
    const name = uniqueCopyName(source.name, editor.clientAuthRows.map((row) => row.name).filter(Boolean), 31)
    setAuthEditor({ index: null, row: { ...source, name, originalName: '', entry: source.entry ? cloneElement(source.entry) : null } })
    setAuthError('')
  }
  const closeAuthEditor = (): void => {
    setAuthEditor(null)
    setAuthError('')
  }
  const saveAuthEditor = (): void => {
    if (!editor || !authEditor) return
    const row = authEditor.row
    const name = row.name.trim()
    if (!name) {
      setAuthError(isEnglish ? 'Enter a name.' : '请输入名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 31) {
      setAuthError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.clientAuthRows.some((item, index) => index !== authEditor.index && item.name.toLowerCase() === name.toLowerCase())) {
      setAuthError(isEnglish ? `An authentication entry named “${name}” already exists.` : `已存在同名认证配置“${name}”。`)
      return
    }
    if (!row.authProfile.trim()) {
      setAuthError(isEnglish ? 'Select an Authentication Profile.' : '请选择认证配置文件。')
      return
    }
    if (authProfiles.length > 0 && !authProfiles.includes(row.authProfile)) {
      setAuthError(isEnglish ? `Authentication Profile “${row.authProfile}” was not found on this device.` : `未在设备上找到认证配置文件“${row.authProfile}”。`)
      return
    }
    if ((row.authMessage ?? '').length > 256) {
      setAuthError(isEnglish ? 'Authentication Message can be up to 256 characters.' : '认证消息最多 256 个字符。')
      return
    }
    const nextRow = { ...row, name, originalName: authEditor.index === null ? '' : editor.clientAuthRows[authEditor.index].originalName }
    const nextRows = authEditor.index === null
      ? [...editor.clientAuthRows, nextRow]
      : editor.clientAuthRows.map((item, index) => index === authEditor.index ? nextRow : item)
    updateEditor({ clientAuthRows: nextRows })
    setAuthEditor(null)
    setAuthError('')
    setAuthSelection([])
  }
  const removeAuth = (): void => {
    if (!editor || authSelection.length === 0) return
    updateEditor({ clientAuthRows: editor.clientAuthRows.filter((_, index) => !authSelection.includes(index)) })
    setAuthSelection([])
    setAuthEditor(null)
  }
  const moveAuth = (direction: -1 | 1): void => {
    if (!editor || authSelection.length !== 1) return
    const from = authSelection[0]
    const to = from + direction
    if (to < 0 || to >= editor.clientAuthRows.length) return
    const next = [...editor.clientAuthRows]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    updateEditor({ clientAuthRows: next })
    setAuthSelection([to])
  }
  const toggleAuthSelection = (index: number, checked: boolean): void => {
    setAuthSelection((current) => checked ? [...new Set([...current, index])] : current.filter((item) => item !== index))
  }

  const requiredMissing = (candidate: PortalEditor): boolean => !candidate.name.trim() || !candidate.localInterface
  const overrideMismatch = Boolean(editor && !editor.clientAgentOverrideKeyClear && editor.clientAgentOverrideKey.trim() && editor.clientAgentOverrideKey.trim() !== agentOverrideConfirm.trim())
  const okDisabled = !editor || saving || requiredMissing(editor) || overrideMismatch

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    if (overrideMismatch) {
      setActiveTab('agent')
      setFormError(isEnglish ? 'The Agent User Override Key confirmation does not match.' : 'Agent 用户覆盖密钥的两次输入不一致。')
      return
    }
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a portal name.' : '请输入门户名称。')
      return
    }
    if (!validName(name)) {
      setFormError(isEnglish ? 'Portal name must start with a letter, contain up to 31 letters, numbers, dots, underscores or hyphens.' : '门户名称需以字母开头，最多 31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A GlobalProtect portal with this name already exists.' : '已存在同名 GlobalProtect 门户。')
      return
    }
    if (!editor.localInterface) {
      setFormError(isEnglish ? 'Select the interface for the portal.' : '请选择门户的接口。')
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
    const authNames = new Set<string>()
    for (const row of editor.clientAuthRows) {
      const rowName = row.name.trim()
      if (!rowName) {
        setFormError(isEnglish ? 'Enter a name for every client authentication entry.' : '请为每条客户端认证配置填写名称。')
        return
      }
      if (authNames.has(rowName.toLowerCase())) {
        setFormError(isEnglish ? `Client authentication entry name “${rowName}” is duplicated.` : `客户端认证配置名称“${rowName}”重复。`)
        return
      }
      authNames.add(rowName.toLowerCase())
      if (!row.authProfile.trim()) {
        setFormError(isEnglish ? `Select an authentication profile for entry “${rowName}”.` : `请为认证配置“${rowName}”选择认证配置文件。`)
        return
      }
      if (authProfiles.length > 0 && !authProfiles.includes(row.authProfile)) {
        setFormError(isEnglish ? `Authentication profile “${row.authProfile}” was not found on this device.` : `未在设备上找到认证配置文件“${row.authProfile}”。`)
        return
      }
      if ((row.authMessage ?? '').length > 256) {
        setFormError(isEnglish ? 'Authentication Message can be up to 256 characters.' : '认证消息最多 256 个字符。')
        return
      }
    }
    if (editor.dataCollectionCertProfile.trim() && certificateProfiles.length > 0 && !certificateProfiles.includes(editor.dataCollectionCertProfile.trim())) {
      setFormError(isEnglish ? 'Select an existing certificate profile for Portal Data Collection.' : '请选择设备上已存在的门户数据收集证书配置文件。')
      return
    }
    const customCheckError = validatePortalCustomChecks(editor, isEnglish)
    if (customCheckError) {
      setFormError(customCheckError)
      return
    }
    const clientlessError = validatePortalClientless(editor, isEnglish, zones, dnsProxies)
    if (clientlessError) {
      setFormError(clientlessError)
      return
    }
    const clientConfigError = validatePortalClientConfig(editor, isEnglish, certificates, welcomePages)
    if (clientConfigError) {
      setFormError(clientConfigError)
      return
    }
    const satelliteError = validatePortalSatellite(editor, isEnglish, certificates)
    if (satelliteError) {
      setFormError(satelliteError)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `GlobalProtect portal “${name}” created (not yet committed).` : `已创建 GlobalProtect 门户“${name}”（尚未提交）。`
        : isEnglish ? `GlobalProtect portal “${name}” saved (not yet committed).` : `已保存 GlobalProtect 门户“${name}”（尚未提交）。`, 'success')
      setEditor(null)
      setClientConfigDetail(null)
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
      title: isEnglish ? 'Delete GlobalProtect Portal' : '删除 GlobalProtect 门户',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete GlobalProtect portal “${selectedEntries[0].attributes.name ?? ''}”?` : `确定删除 GlobalProtect 门户“${selectedEntries[0].attributes.name ?? ''}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected GlobalProtect portals?` : `确定删除选中的 ${selectedEntries.length} 个 GlobalProtect 门户吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} GlobalProtect portal(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个 GlobalProtect 门户（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Interface', 'IP', 'SSL/TLS Service Profile', 'Authentication Profile', 'Certificate Profile', 'Info']
    const lines = rows.map(({ name, data, clientConfigs }) => [name, vsysName, data.localInterface, data.localIp, data.sslProfile, [...new Set(data.clientAuthRows.map((row) => row.authProfile).filter(Boolean))].join('; '), data.certProfile, clientConfigs > 0 ? `${clientConfigs} Client Config(s)` : ''].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'global-protect-portals.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 151, render: ({ entry, name }: (typeof rows)[number]) => <button type="button" className="cwui-link" title={name} onClick={(event) => { event.stopPropagation(); openEdit(entry) }}>{name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 151, render: () => vsysName },
    { key: 'interface', label: isEnglish ? 'INTERFACE' : '接口', width: 151, render: ({ data }: (typeof rows)[number]) => data.localInterface || '—' },
    { key: 'ip', label: 'IP', width: 151, render: ({ data }: (typeof rows)[number]) => data.localIp || '—' },
    { key: 'ssl', label: isEnglish ? 'SSL/TLS SERVICE PROFILE' : 'SSL/TLS 服务配置', width: 151, render: ({ data }: (typeof rows)[number]) => data.sslProfile || '—' },
    { key: 'auth', label: isEnglish ? 'AUTHENTICATION PROFILE' : '认证配置文件', width: 151, render: ({ data }: (typeof rows)[number]) => [...new Set(data.clientAuthRows.map((row) => row.authProfile).filter(Boolean))].join('; ') || '—' },
    { key: 'cert', label: isEnglish ? 'CERTIFICATE PROFILE' : '证书配置文件', width: 151, render: ({ data }: (typeof rows)[number]) => data.certProfile || '—' },
    { key: 'info', label: 'INFO', width: 151, render: ({ clientConfigs }: (typeof rows)[number]) => clientConfigs > 0 ? (isEnglish ? `${clientConfigs} Client Config(s)` : `${clientConfigs} 条客户端配置`) : '' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'ticket', label: isEnglish ? 'Generate Ticket' : '生成票据', icon: <Ticket size={14} />, onClick: openTicket, disabled: offline || selectedEntries.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  const interfaceOptions = useMemo(() => [...new Set([editor?.localInterface, ...interfaces].filter((value): value is string => Boolean(value)))], [editor?.localInterface, interfaces])
  const sslOptions = useMemo(() => [...new Set([editor?.sslProfile, ...sslProfiles].filter((value): value is string => Boolean(value)))], [editor?.sslProfile, sslProfiles])
  const authOptions = useMemo(() => [...new Set([authEditor?.row.authProfile, ...authProfiles].filter((value): value is string => Boolean(value)))], [authEditor?.row.authProfile, authProfiles])
  const localIpOptions = useMemo(() => [...new Set([editor?.localIp, ...interfaceAddresses].filter((value): value is string => Boolean(value)))], [editor?.localIp, interfaceAddresses])

  const generalTab = editor ? (
    <>
      <CwFormRow label={isEnglish ? 'Name' : '名称'}>
        <input id="cw-gp-portal-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
      </CwFormRow>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Network Settings' : '网络设置'}</legend>
        <CwFormRow label={isEnglish ? 'Interface' : '接口'}>
          <select id="cw-gp-portal-interface" className={`cwui-select ${!editor.localInterface ? 'is-invalid' : ''}`} value={editor.localInterface} onChange={(event) => updateEditor({ localInterface: event.target.value })}>
            <option value="" />
            {interfaceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'IP Address Type' : 'IP 地址类型'}>
          <select id="cw-gp-portal-ipfamily" className="cwui-select" value={editor.ipFamily} onChange={(event) => updateEditor({ ipFamily: event.target.value })}>
            {IP_FAMILIES.map((item) => <option key={item.value} value={item.value}>{isEnglish ? item.en : item.zh}</option>)}
          </select>
        </CwFormRow>
        <CwFormRow label={editor.ipFamily === 'ipv6' ? (isEnglish ? 'IPv6 Address' : 'IPv6 地址') : isEnglish ? 'IPv4 Address' : 'IPv4 地址'}>
          <select id="cw-gp-portal-ip" className="cwui-select" value={editor.localIp} onChange={(event) => updateEditor({ localIp: event.target.value })}>
            <option value="">{isEnglish ? 'None' : '无'}</option>
            {localIpOptions.map((address) => <option key={address} value={address}>{address}</option>)}
          </select>
        </CwFormRow>
      </fieldset>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Appearance' : '外观'}</legend>
        <CwFormRow label={isEnglish ? 'Portal Login Page' : '门户登录页面'}>
          <select id="cw-gp-portal-login-page" className="cwui-select" value={editor.customLoginPage === 'factory-default' ? '' : editor.customLoginPage} onChange={(event) => updateEditor({ customLoginPage: event.target.value })}>
            {pageOptions(editor.customLoginPage).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Portal Landing Page' : '门户着陆页面'}>
          <select id="cw-gp-portal-home-page" className="cwui-select" value={editor.customHomePage === 'factory-default' ? '' : editor.customHomePage} onChange={(event) => updateEditor({ customHomePage: event.target.value })}>
            {pageOptions(editor.customHomePage).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'App Help Page' : '应用帮助页面'}>
          <select id="cw-gp-portal-help-page" className="cwui-select" value={editor.customHelpPage === 'factory-default' ? '' : editor.customHelpPage} onChange={(event) => updateEditor({ customHelpPage: event.target.value })}>
            {pageOptions(editor.customHelpPage).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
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
          <select id="cw-gp-portal-log-forwarding" className="cwui-select" value={editor.logSetting} onChange={(event) => updateEditor({ logSetting: event.target.value })}>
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
          <select id="cw-gp-portal-ssl" className="cwui-select" value={editor.sslProfile} onChange={(event) => updateEditor({ sslProfile: event.target.value })}>
            <option value="">{isEnglish ? 'None' : '无'}</option>
            {sslOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </CwFormRow>
      </fieldset>
      <div className="cwui-section-title">{isEnglish ? 'Client Authentication' : '客户端认证'}</div>
      <div className="cwui-auth-grid-wrap">
        <table className="cwui-auth-grid">
          <thead>
            <tr>
              <th className="cwui-check-head" />
              <th>{isEnglish ? 'NAME' : '名称'}</th>
              <th>OS</th>
              <th>{isEnglish ? 'AUTHENTICATION PROFILE' : '认证配置文件'}</th>
              <th>{isEnglish ? 'AUTO RETRIEVE PASSCODE' : '自动获取动态口令'}</th>
              <th>{isEnglish ? 'USE DEFAULT BROWSER' : '使用默认浏览器'}</th>
              <th>{isEnglish ? 'USERNAME LABEL' : '用户名标签'}</th>
              <th>{isEnglish ? 'PASSWORD LABEL' : '密码标签'}</th>
              <th>{isEnglish ? 'AUTHENTICATION MESSAGE' : '认证消息'}</th>
              <th>{isEnglish ? 'ALLOW AUTHENTICATION WITH USER CREDENTIALS OR CLIENT CERTIFICATE' : '允许用户凭据或客户端证书认证'}</th>
            </tr>
          </thead>
          <tbody>
            {editor.clientAuthRows.length === 0 ? (
              <tr><td colSpan={10} className="cwui-auth-empty" /></tr>
            ) : editor.clientAuthRows.map((row, index) => (
              <tr key={`${row.originalName}-${index}`} className={authSelection.includes(index) ? 'is-selected' : undefined}>
                <td className="cwui-check-cell"><input type="checkbox" className="cwui-row-check" checked={authSelection.includes(index)} onChange={(event) => toggleAuthSelection(index, event.target.checked)} /></td>
                <td><button type="button" className="cwui-link" onClick={() => openAuthEdit(index)}>{row.name}</button></td>
                <td>{row.os}</td>
                <td>{row.authProfile}</td>
                <td>{row.autoRetrievePasscode ? (isEnglish ? 'Yes' : '是') : ''}</td>
                <td>{row.useDefaultBrowser ? (isEnglish ? 'Yes' : '是') : ''}</td>
                <td>{row.usernameLabel ?? ''}</td>
                <td>{row.passwordLabel ?? ''}</td>
                <td>{row.authMessage ?? ''}</td>
                <td>{row.credentialOrCert === 'yes' ? (isEnglish ? 'Yes' : '是') : (isEnglish ? 'No' : '否')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <CwActionBar actions={[
        { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openAuthCreate },
        { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: removeAuth, disabled: authSelection.length === 0 },
        { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneAuth, disabled: authSelection.length !== 1 },
        { key: 'up', label: isEnglish ? 'Move Up' : '上移', icon: <ArrowUp size={14} />, onClick: () => moveAuth(-1), disabled: authSelection.length !== 1 || authSelection[0] === 0 },
        { key: 'down', label: isEnglish ? 'Move Down' : '下移', icon: <ArrowDown size={14} />, onClick: () => moveAuth(1), disabled: authSelection.length !== 1 || authSelection[0] === editor.clientAuthRows.length - 1 }
      ]} />
      <CwFormRow label={isEnglish ? 'Certificate Profile' : '证书配置文件'}>
        <select id="cw-gp-portal-cert" className="cwui-select" value={editor.certProfile} onChange={(event) => updateEditor({ certProfile: event.target.value })}>
          <option value="">{isEnglish ? 'None' : '无'}</option>
          {certificateProfiles.map((name) => <option key={name} value={name}>{name}</option>)}
          {editor.certProfile && !certificateProfiles.includes(editor.certProfile) ? <option value={editor.certProfile}>{editor.certProfile}</option> : null}
        </select>
      </CwFormRow>
    </>
  ) : null

  const clientlessAppDraft = (): ClientlessAppMappingRow => ({
    key: nextPortalRowKey('clientless-app'),
    name: '',
    sourceUsers: '',
    applications: [],
    enableAddressBar: true,
    displayAgentDownloadLink: true
  })
  const clientlessProxyDraft = (): ClientlessProxyRow => ({
    key: nextPortalRowKey('clientless-proxy'),
    name: '',
    domains: [],
    useProxy: false,
    server: '',
    port: '',
    user: '',
    password: '',
    passwordPresent: false
  })
  const startClientlessApp = (): void => {
    setClientlessEditorError('')
    setClientlessAppSelection([])
    setClientlessAppEditor({ key: nextPortalRowKey('clientless-app'), isNew: true, draft: clientlessAppDraft() })
  }
  const editClientlessApp = (row: ClientlessAppMappingRow): void => {
    setClientlessEditorError('')
    setClientlessAppSelection([row.key])
    setClientlessAppEditor({ key: row.key, isNew: false, draft: { ...row, applications: [...row.applications] } })
  }
  const updateClientlessAppDraft = (patch: Partial<ClientlessAppMappingRow>): void => {
    setClientlessAppEditor((current) => current ? { ...current, draft: { ...current.draft, ...patch } } : current)
    setClientlessEditorError('')
  }
  const saveClientlessApp = (): void => {
    if (!editor || !clientlessAppEditor || !clientlessAppEditor.draft) return
    const name = clientlessAppEditor.draft.name.trim()
    if (!name) { setClientlessEditorError(isEnglish ? 'Enter a name.' : '请输入名称。'); return }
    if (name.length > 31) { setClientlessEditorError(isEnglish ? 'Name can be up to 31 characters.' : '名称最多 31 个字符。'); return }
    if (editor.clientlessAppMappings.some((row) => row.key !== clientlessAppEditor.key && row.name.trim() === name)) {
      setClientlessEditorError(isEnglish ? 'A clientless application mapping with this name already exists.' : '已存在同名无客户端应用映射。'); return
    }
    const next = { ...clientlessAppEditor.draft, key: clientlessAppEditor.key, name }
    updateEditor({ clientlessAppMappings: clientlessAppEditor.isNew ? [...editor.clientlessAppMappings, next] : editor.clientlessAppMappings.map((row) => row.key === next.key ? next : row) })
    setClientlessAppSelection([next.key])
    setClientlessAppEditor(null)
  }
  const deleteSelectedClientlessApps = (): void => {
    if (!editor || clientlessAppSelection.length === 0) return
    const removed = new Set(clientlessAppSelection)
    updateEditor({ clientlessAppMappings: editor.clientlessAppMappings.filter((row) => !removed.has(row.key)) })
    setClientlessAppSelection([])
  }
  const cloneSelectedClientlessApp = (): void => {
    if (!editor || clientlessAppSelection.length !== 1) return
    const source = editor.clientlessAppMappings.find((row) => row.key === clientlessAppSelection[0])
    if (!source) return
    setClientlessEditorError('')
    setClientlessAppEditor({
      key: nextPortalRowKey('clientless-app'),
      isNew: true,
      draft: {
        ...source,
        key: nextPortalRowKey('clientless-app'),
        name: uniqueCopyName(source.name, editor.clientlessAppMappings.map((row) => row.name).filter(Boolean), 31)
      }
    })
  }
  const moveSelectedClientlessApp = (delta: -1 | 1): void => {
    if (!editor || clientlessAppSelection.length !== 1) return
    const index = editor.clientlessAppMappings.findIndex((row) => row.key === clientlessAppSelection[0])
    const target = index + delta
    if (index < 0 || target < 0 || target >= editor.clientlessAppMappings.length) return
    const next = [...editor.clientlessAppMappings]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    updateEditor({ clientlessAppMappings: next })
  }
  const startClientlessProxy = (): void => {
    setClientlessEditorError('')
    setClientlessProxySelection([])
    setClientlessProxyEditor({ key: nextPortalRowKey('clientless-proxy'), isNew: true, draft: clientlessProxyDraft() })
  }
  const editClientlessProxy = (row: ClientlessProxyRow): void => {
    setClientlessEditorError('')
    setClientlessProxySelection([row.key])
    setClientlessProxyEditor({ key: row.key, isNew: false, draft: { ...row, domains: [...row.domains] } })
  }
  const updateClientlessProxyDraft = (patch: Partial<ClientlessProxyRow>): void => {
    setClientlessProxyEditor((current) => current ? { ...current, draft: { ...current.draft, ...patch } } : current)
    setClientlessEditorError('')
  }
  const saveClientlessProxy = (): void => {
    if (!editor || !clientlessProxyEditor) return
    const name = clientlessProxyEditor.draft.name.trim()
    if (!name) { setClientlessEditorError(isEnglish ? 'Enter a name.' : '请输入名称。'); return }
    if (name.length > 31) { setClientlessEditorError(isEnglish ? 'Name can be up to 31 characters.' : '名称最多 31 个字符。'); return }
    if (editor.clientlessProxies.some((row) => row.key !== clientlessProxyEditor.key && row.name.trim() === name)) {
      setClientlessEditorError(isEnglish ? 'A clientless proxy with this name already exists.' : '已存在同名无客户端代理配置。'); return
    }
    const port = clientlessProxyEditor.draft.port.trim()
    if (clientlessProxyEditor.draft.useProxy && (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)) {
      setClientlessEditorError(isEnglish ? 'Port must be between 1 and 65535.' : '端口必须在 1–65535 之间。'); return
    }
    const next = { ...clientlessProxyEditor.draft, key: clientlessProxyEditor.key, name }
    updateEditor({ clientlessProxies: clientlessProxyEditor.isNew ? [...editor.clientlessProxies, next] : editor.clientlessProxies.map((row) => row.key === next.key ? next : row) })
    setClientlessProxySelection([next.key])
    setClientlessProxyEditor(null)
  }
  const deleteSelectedClientlessProxies = (): void => {
    if (!editor || clientlessProxySelection.length === 0) return
    const removed = new Set(clientlessProxySelection)
    updateEditor({ clientlessProxies: editor.clientlessProxies.filter((row) => !removed.has(row.key)) })
    setClientlessProxySelection([])
  }
  const moveSelectedClientlessProxy = (delta: -1 | 1): void => {
    if (!editor || clientlessProxySelection.length !== 1) return
    const index = editor.clientlessProxies.findIndex((row) => row.key === clientlessProxySelection[0])
    const target = index + delta
    if (index < 0 || target < 0 || target >= editor.clientlessProxies.length) return
    const next = [...editor.clientlessProxies]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    updateEditor({ clientlessProxies: next })
  }
  const updateClientlessCrypto = (patch: Partial<ClientlessCryptoState>): void => {
    if (!editor) return
    updateEditor({ clientlessCrypto: { ...editor.clientlessCrypto, ...patch } })
  }

  const clientlessTab = editor ? (
    <>
      <div className="cwui-dialog-tabs" role="tablist">
        {CLIENTLESS_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={clientlessSubTab === tab.key}
            className={`cwui-dialog-tab ${clientlessSubTab === tab.key ? 'is-active' : ''}`}
            onClick={() => setClientlessSubTab(tab.key)}
          >
            {isEnglish ? tab.en : tab.zh}
          </button>
        ))}
      </div>
      {clientlessSubTab === 'general' ? (
        <fieldset className="cwui-fieldset">
          <legend>{isEnglish ? 'General' : '常规'}</legend>
          <div className="cwui-acl-help">{isEnglish ? 'Optional. Leave all fields blank to disable; when configured, a DNS Proxy object is required.' : '可选。所有字段留空表示禁用；启用时必须选择 DNS Proxy 对象。'}</div>
          <CwFormRow label={isEnglish ? 'Hostname' : '主机名'}>
            <input id="cw-gp-portal-clientless-hostname" className="cwui-input" value={editor.clientlessHostname} spellCheck={false} placeholder="clientless.example.com" onChange={(event) => updateEditor({ clientlessHostname: event.target.value })} />
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Security Zones' : '安全区域'}>
            <select id="cw-gp-portal-clientless-zone" className="cwui-select" value={editor.clientlessZone} onChange={(event) => updateEditor({ clientlessZone: event.target.value })}>
              <option value="">{isEnglish ? 'Not set (optional)' : '未设置（可选）'}</option>
              {zones.map((name) => <option key={name} value={name}>{name}</option>)}
              {editor.clientlessZone && !zones.includes(editor.clientlessZone) ? <option value={editor.clientlessZone}>{editor.clientlessZone}</option> : null}
            </select>
          </CwFormRow>
          <CwFormRow label="DNS Proxy">
            <select id="cw-gp-portal-clientless-dnsproxy" className="cwui-select" value={editor.clientlessDnsProxy} onChange={(event) => updateEditor({ clientlessDnsProxy: event.target.value })}>
              <option value="">{isEnglish ? 'Select a DNS Proxy...' : '请选择 DNS Proxy...'}</option>
              {dnsProxies.map((name) => <option key={name} value={name}>{name}</option>)}
              {editor.clientlessDnsProxy && !dnsProxies.includes(editor.clientlessDnsProxy) ? <option value={editor.clientlessDnsProxy}>{editor.clientlessDnsProxy}</option> : null}
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Login Lifetime' : '登录有效期'}>
            <div className="cwui-combo-pair">
              <select id="cw-gp-portal-clientless-login-unit" className="cwui-select" value={editor.clientlessLoginUnit} onChange={(event) => updateEditor({ clientlessLoginUnit: event.target.value === 'minutes' ? 'minutes' : 'hours' })}>
                <option value="hours">{isEnglish ? 'Hours' : '小时'}</option>
                <option value="minutes">{isEnglish ? 'Minutes' : '分钟'}</option>
              </select>
              <input id="cw-gp-portal-clientless-login-value" className="cwui-input" value={editor.clientlessLoginValue} spellCheck={false} placeholder={editor.clientlessLoginUnit === 'hours' ? '3' : '180'} onChange={(event) => updateEditor({ clientlessLoginValue: event.target.value })} />
            </div>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Inactivity Timeout' : '非活动注销'}>
            <div className="cwui-combo-pair">
              <select id="cw-gp-portal-clientless-inactivity-unit" className="cwui-select" value={editor.clientlessInactivityUnit} onChange={(event) => updateEditor({ clientlessInactivityUnit: event.target.value === 'hours' ? 'hours' : 'minutes' })}>
                <option value="minutes">{isEnglish ? 'Minutes' : '分钟'}</option>
                <option value="hours">{isEnglish ? 'Hours' : '小时'}</option>
              </select>
              <input id="cw-gp-portal-clientless-inactivity-value" className="cwui-input" value={editor.clientlessInactivityValue} spellCheck={false} placeholder={editor.clientlessInactivityUnit === 'minutes' ? '30' : '1'} onChange={(event) => updateEditor({ clientlessInactivityValue: event.target.value })} />
            </div>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Max User' : '最大用户'}>
            <input id="cw-gp-portal-clientless-maxuser" className="cwui-input" value={editor.clientlessMaxUser} spellCheck={false} placeholder="30000" onChange={(event) => updateEditor({ clientlessMaxUser: event.target.value })} />
          </CwFormRow>
          {dnsProxies.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No DNS Proxy objects were found. Create one under Network > DNS Proxy before enabling Clientless VPN.' : '尚未找到 DNS Proxy 对象；启用无客户端 VPN 前请先到 网络 > DNS 代理 创建。'}</div> : null}
        </fieldset>
      ) : null}
      {clientlessSubTab === 'applications' ? (
        <div className="cwui-gp-clientless-panel">
          <CwGrid
            groups={[{ columns: [
              { key: 'name', label: isEnglish ? 'CONFIGS' : '配置', width: 220, render: (row: ClientlessAppMappingRow) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); editClientlessApp(row) }}>{row.name || (isEnglish ? '(unnamed)' : '（未命名）')}</button> },
              { key: 'sourceUsers', label: isEnglish ? 'USER / USER GROUP' : '用户 / 用户组', width: 190, render: (row: ClientlessAppMappingRow) => row.sourceUsers || 'any' },
              { key: 'applications', label: isEnglish ? 'APPLICATIONS' : '应用程序', render: (row: ClientlessAppMappingRow) => row.applications.join(', ') || '—' }
            ] }]}
            rows={editor.clientlessAppMappings}
            rowKey={(row) => row.key}
            selectedKeys={clientlessAppSelection}
            onSelectKeys={setClientlessAppSelection}
            isEnglish={isEnglish}
          />
          <div className="cwui-gp-grid-toolbar">
            <button type="button" className="cwui-btn" onClick={startClientlessApp}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
            <button type="button" className="cwui-btn" onClick={deleteSelectedClientlessApps} disabled={clientlessAppSelection.length === 0}><CircleMinus size={12} />{isEnglish ? 'Delete' : '删除'}</button>
            <button type="button" className="cwui-btn" onClick={cloneSelectedClientlessApp} disabled={clientlessAppSelection.length !== 1}><Copy size={12} />{isEnglish ? 'Clone' : '克隆'}</button>
            <button type="button" className="cwui-btn" onClick={() => moveSelectedClientlessApp(-1)} disabled={clientlessAppSelection.length !== 1}><ArrowUp size={12} />{isEnglish ? 'Move Up' : '上移'}</button>
            <button type="button" className="cwui-btn" onClick={() => moveSelectedClientlessApp(1)} disabled={clientlessAppSelection.length !== 1}><ArrowDown size={12} />{isEnglish ? 'Move Down' : '下移'}</button>
          </div>
        </div>
      ) : null}
      {clientlessSubTab === 'crypto' ? (
        <div className="cwui-gp-clientless-panel">
          <fieldset className="cwui-fieldset">
            <legend>{isEnglish ? 'Protocol Versions' : '协议版本'}</legend>
            <CwFormRow label={isEnglish ? 'Minimum Version' : '最低版本'}>
              <select id="cw-gp-portal-clientless-crypto-min" className="cwui-select" value={editor.clientlessCrypto.minVersion} onChange={(event) => updateClientlessCrypto({ minVersion: event.target.value })}>
                <option value="sslv3">SSLv3.0</option>
                <option value="tls1-0">TLSv1.0</option>
                <option value="tls1-1">TLSv1.1</option>
                <option value="tls1-2">TLSv1.2</option>
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Maximum Version' : '最高版本'}>
              <select id="cw-gp-portal-clientless-crypto-max" className="cwui-select" value={editor.clientlessCrypto.maxVersion} onChange={(event) => updateClientlessCrypto({ maxVersion: event.target.value })}>
                <option value="sslv3">SSLv3.0</option>
                <option value="tls1-0">TLSv1.0</option>
                <option value="tls1-1">TLSv1.1</option>
                <option value="tls1-2">TLSv1.2</option>
                <option value="max">{isEnglish ? 'Max' : '最高'}</option>
              </select>
            </CwFormRow>
          </fieldset>
          <fieldset className="cwui-fieldset">
            <legend>{isEnglish ? 'Key Exchange Algorithms' : '密钥交换算法'}</legend>
            <div className="cwui-gp-check-grid">
              <label className="cwui-check"><input id="cw-gp-portal-clientless-key-rsa" type="checkbox" checked={editor.clientlessCrypto.keyRsa} onChange={(event) => updateClientlessCrypto({ keyRsa: event.target.checked })} /><span>RSA</span></label>
              <label className="cwui-check"><input id="cw-gp-portal-clientless-key-dhe" type="checkbox" checked={editor.clientlessCrypto.keyDhe} onChange={(event) => updateClientlessCrypto({ keyDhe: event.target.checked })} /><span>DHE</span></label>
              <label className="cwui-check"><input id="cw-gp-portal-clientless-key-ecdhe" type="checkbox" checked={editor.clientlessCrypto.keyEcdhe} onChange={(event) => updateClientlessCrypto({ keyEcdhe: event.target.checked })} /><span>ECDHE</span></label>
            </div>
          </fieldset>
          <fieldset className="cwui-fieldset">
            <legend>{isEnglish ? 'Encryption Algorithms' : '加密算法'}</legend>
            <div className="cwui-gp-check-grid">
              <label className="cwui-check"><input id="cw-gp-portal-clientless-enc-3des" type="checkbox" checked={editor.clientlessCrypto.enc3des} onChange={(event) => updateClientlessCrypto({ enc3des: event.target.checked })} /><span>3DES</span></label>
              <label className="cwui-check"><input id="cw-gp-portal-clientless-enc-rc4" type="checkbox" checked={editor.clientlessCrypto.encRc4} onChange={(event) => updateClientlessCrypto({ encRc4: event.target.checked })} /><span>RC4</span></label>
              <label className="cwui-check"><input id="cw-gp-portal-clientless-enc-aes128cbc" type="checkbox" checked={editor.clientlessCrypto.encAes128Cbc} onChange={(event) => updateClientlessCrypto({ encAes128Cbc: event.target.checked })} /><span>AES128-CBC</span></label>
              <label className="cwui-check"><input id="cw-gp-portal-clientless-enc-aes256cbc" type="checkbox" checked={editor.clientlessCrypto.encAes256Cbc} onChange={(event) => updateClientlessCrypto({ encAes256Cbc: event.target.checked })} /><span>AES256-CBC</span></label>
              <label className="cwui-check"><input id="cw-gp-portal-clientless-enc-aes128gcm" type="checkbox" checked={editor.clientlessCrypto.encAes128Gcm} onChange={(event) => updateClientlessCrypto({ encAes128Gcm: event.target.checked })} /><span>AES128-GCM</span></label>
              <label className="cwui-check"><input id="cw-gp-portal-clientless-enc-aes256gcm" type="checkbox" checked={editor.clientlessCrypto.encAes256Gcm} onChange={(event) => updateClientlessCrypto({ encAes256Gcm: event.target.checked })} /><span>AES256-GCM</span></label>
            </div>
          </fieldset>
          <fieldset className="cwui-fieldset">
            <legend>{isEnglish ? 'Authentication Algorithms' : '认证算法'}</legend>
            <div className="cwui-gp-check-grid">
              <label className="cwui-check"><input id="cw-gp-portal-clientless-auth-md5" type="checkbox" checked={editor.clientlessCrypto.authMd5} onChange={(event) => updateClientlessCrypto({ authMd5: event.target.checked })} /><span>MD5</span></label>
              <label className="cwui-check"><input id="cw-gp-portal-clientless-auth-sha1" type="checkbox" checked={editor.clientlessCrypto.authSha1} onChange={(event) => updateClientlessCrypto({ authSha1: event.target.checked })} /><span>SHA1</span></label>
              <label className="cwui-check"><input id="cw-gp-portal-clientless-auth-sha256" type="checkbox" checked={editor.clientlessCrypto.authSha256} onChange={(event) => updateClientlessCrypto({ authSha256: event.target.checked })} /><span>SHA256</span></label>
              <label className="cwui-check"><input id="cw-gp-portal-clientless-auth-sha384" type="checkbox" checked={editor.clientlessCrypto.authSha384} onChange={(event) => updateClientlessCrypto({ authSha384: event.target.checked })} /><span>SHA384</span></label>
            </div>
          </fieldset>
          <fieldset className="cwui-fieldset">
            <legend>{isEnglish ? 'Server Certificate Verification' : '服务器证书验证'}</legend>
            <div className="cwui-gp-check-stack">
              <label className="cwui-check"><input id="cw-gp-portal-clientless-verify-expired" type="checkbox" checked={editor.clientlessCrypto.blockExpired} onChange={(event) => updateClientlessCrypto({ blockExpired: event.target.checked })} /><span>{isEnglish ? 'Block sessions with expired certificates' : '阻止使用已过期证书的会话'}</span></label>
              <label className="cwui-check"><input id="cw-gp-portal-clientless-verify-untrusted" type="checkbox" checked={editor.clientlessCrypto.blockUntrusted} onChange={(event) => updateClientlessCrypto({ blockUntrusted: event.target.checked })} /><span>{isEnglish ? 'Block sessions with untrusted issuers' : '阻止使用不受信任颁发者的会话'}</span></label>
              <label className="cwui-check"><input id="cw-gp-portal-clientless-verify-unknown" type="checkbox" checked={editor.clientlessCrypto.blockUnknown} onChange={(event) => updateClientlessCrypto({ blockUnknown: event.target.checked })} /><span>{isEnglish ? 'Block sessions with unknown certificate status' : '阻止证书状态未知的会话'}</span></label>
              <label className="cwui-check"><input id="cw-gp-portal-clientless-verify-timeout" type="checkbox" checked={editor.clientlessCrypto.blockTimeout} onChange={(event) => updateClientlessCrypto({ blockTimeout: event.target.checked })} /><span>{isEnglish ? 'Block sessions on certificate status check timeout' : '证书状态检查超时时阻止会话'}</span></label>
            </div>
          </fieldset>
        </div>
      ) : null}
      {clientlessSubTab === 'proxy' ? (
        <div className="cwui-gp-clientless-panel">
          <CwGrid
            groups={[{ columns: [
              { key: 'name', label: isEnglish ? 'CONFIGS' : '配置', width: 170, render: (row: ClientlessProxyRow) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); editClientlessProxy(row) }}>{row.name || (isEnglish ? '(unnamed)' : '（未命名）')}</button> },
              { key: 'domains', label: isEnglish ? 'DOMAINS' : '域名', width: 240, render: (row: ClientlessProxyRow) => row.domains.join(', ') || '—' },
              { key: 'useProxy', label: isEnglish ? 'PROXY ENABLED' : '代理已启用', width: 110, render: (row: ClientlessProxyRow) => row.useProxy ? (isEnglish ? 'Yes' : '是') : (isEnglish ? 'No' : '否') },
              { key: 'server', label: isEnglish ? 'PROXY SERVER' : '代理服务器', width: 150, render: (row: ClientlessProxyRow) => row.server || '—' },
              { key: 'port', label: isEnglish ? 'PORT' : '端口', width: 80, render: (row: ClientlessProxyRow) => row.port || '—' }
            ] }]}
            rows={editor.clientlessProxies}
            rowKey={(row) => row.key}
            selectedKeys={clientlessProxySelection}
            onSelectKeys={setClientlessProxySelection}
            isEnglish={isEnglish}
          />
          <div className="cwui-gp-grid-toolbar">
            <button type="button" className="cwui-btn" onClick={startClientlessProxy}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
            <button type="button" className="cwui-btn" onClick={deleteSelectedClientlessProxies} disabled={clientlessProxySelection.length === 0}><CircleMinus size={12} />{isEnglish ? 'Delete' : '删除'}</button>
            <button type="button" className="cwui-btn" onClick={() => moveSelectedClientlessProxy(-1)} disabled={clientlessProxySelection.length !== 1}><ArrowUp size={12} />{isEnglish ? 'Move Up' : '上移'}</button>
            <button type="button" className="cwui-btn" onClick={() => moveSelectedClientlessProxy(1)} disabled={clientlessProxySelection.length !== 1}><ArrowDown size={12} />{isEnglish ? 'Move Down' : '下移'}</button>
          </div>
        </div>
      ) : null}
      {clientlessSubTab === 'advanced' ? (
        <fieldset className="cwui-fieldset">
          <legend>{isEnglish ? 'Advanced Settings' : '高级设置'}</legend>
          <CwFormRow label={isEnglish ? 'Excluded Domains' : '排除的域名'}>
            <CwTagInput
              value={editor.clientlessExcludedDomains}
              onChange={(clientlessExcludedDomains) => updateEditor({ clientlessExcludedDomains })}
              placeholder={isEnglish ? 'Type a domain and press Enter...' : '输入域名后按 Enter...'}
              isEnglish={isEnglish}
              inputId="cw-gp-portal-clientless-excluded-domains"
            />
          </CwFormRow>
        </fieldset>
      ) : null}
      {clientlessAppEditor ? (
        <CwDialog
          title={isEnglish ? 'Applications To User Mapping' : '应用程序到用户映射'}
          isEnglish={isEnglish}
          width={600}
          onCancel={() => { setClientlessAppEditor(null); setClientlessEditorError('') }}
          onConfirm={saveClientlessApp}
          confirmDisabled={!clientlessAppEditor.draft.name.trim()}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-gp-clientless-app-name" className="cwui-input" value={clientlessAppEditor.draft.name} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateClientlessAppDraft({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label="">
              <label className="cwui-check"><input id="cw-gp-clientless-app-addressbar" type="checkbox" checked={clientlessAppEditor.draft.enableAddressBar} onChange={(event) => updateClientlessAppDraft({ enableAddressBar: event.target.checked })} /><span>{isEnglish ? 'Display application URL address bar' : '显示应用程序 URL 地址栏'}</span></label>
            </CwFormRow>
            <CwFormRow label="">
              <label className="cwui-check"><input id="cw-gp-clientless-app-agentlink" type="checkbox" checked={clientlessAppEditor.draft.displayAgentDownloadLink} onChange={(event) => updateClientlessAppDraft({ displayAgentDownloadLink: event.target.checked })} /><span>{isEnglish ? 'Display GlobalProtect agent download link' : '显示 GlobalProtect 客户端下载链接'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Source User' : '源用户'}>
              <CwTagInput value={clientlessAppEditor.draft.sourceUsers.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(items) => updateClientlessAppDraft({ sourceUsers: items.join(', ') })} isEnglish={isEnglish} inputId="cw-gp-clientless-app-users" exclusiveAny placeholder={isEnglish ? 'any, user or group...' : 'any、用户或用户组...'} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Applications' : '应用程序'}>
              <CwTagInput value={clientlessAppEditor.draft.applications} onChange={(applications) => updateClientlessAppDraft({ applications })} isEnglish={isEnglish} inputId="cw-gp-clientless-app-apps" placeholder={isEnglish ? 'Type an application name and press Enter...' : '输入应用程序名称后按 Enter...'} />
            </CwFormRow>
            {clientlessEditorError ? <div className="cwui-form-error">{clientlessEditorError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
      {clientlessProxyEditor ? (
        <CwDialog
          title={isEnglish ? 'Clientless VPN Proxy' : '无客户端 VPN 代理'}
          isEnglish={isEnglish}
          width={600}
          onCancel={() => { setClientlessProxyEditor(null); setClientlessEditorError('') }}
          onConfirm={saveClientlessProxy}
          confirmDisabled={!clientlessProxyEditor.draft.name.trim()}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-gp-clientless-proxy-name" className="cwui-input" value={clientlessProxyEditor.draft.name} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateClientlessProxyDraft({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Domains' : '域名'}>
              <CwTagInput value={clientlessProxyEditor.draft.domains} onChange={(domains) => updateClientlessProxyDraft({ domains })} isEnglish={isEnglish} inputId="cw-gp-clientless-proxy-domains" placeholder={isEnglish ? 'Type a domain and press Enter...' : '输入域名后按 Enter...'} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Proxy Enabled' : '启用代理'}>
              <label className="cwui-check"><input id="cw-gp-clientless-proxy-enabled" type="checkbox" checked={clientlessProxyEditor.draft.useProxy} onChange={(event) => updateClientlessProxyDraft({ useProxy: event.target.checked })} /><span>{isEnglish ? 'Proxy Enabled' : '启用代理'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Proxy Server' : '代理服务器'}>
              <input id="cw-gp-clientless-proxy-server" className="cwui-input" value={clientlessProxyEditor.draft.server} spellCheck={false} onChange={(event) => updateClientlessProxyDraft({ server: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Port' : '端口'}>
              <input id="cw-gp-clientless-proxy-port" className="cwui-input" value={clientlessProxyEditor.draft.port} inputMode="numeric" placeholder="8080" onChange={(event) => updateClientlessProxyDraft({ port: event.target.value.replace(/[^\d]/g, '') })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'User' : '用户'}>
              <input id="cw-gp-clientless-proxy-user" className="cwui-input" value={clientlessProxyEditor.draft.user} spellCheck={false} autoComplete="off" onChange={(event) => updateClientlessProxyDraft({ user: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Password' : '密码'}>
              <input id="cw-gp-clientless-proxy-password" type="password" className="cwui-input" value={clientlessProxyEditor.draft.password} spellCheck={false} autoComplete="new-password" placeholder={clientlessProxyEditor.draft.passwordPresent ? (isEnglish ? 'Leave blank to keep current password' : '留空保持当前密码') : undefined} onChange={(event) => updateClientlessProxyDraft({ password: event.target.value })} />
            </CwFormRow>
            {clientlessEditorError ? <div className="cwui-form-error">{clientlessEditorError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </>
  ) : null

  const snapshotSatelliteConfigs = (): SatelliteConfigRow[] => (editor?.satelliteConfigs ?? []).map((row) => ({ ...row, gateways: row.gateways.map((gateway) => ({ ...gateway })) }))
  const openNewSatelliteConfig = (): void => {
    if (!editor) return
    const snapshot = snapshotSatelliteConfigs()
    const key = `satcfg-${Date.now()}-${Math.random()}`
    const row: SatelliteConfigRow = { key, name: '', refreshInterval: '24', sourceUsers: '', devices: '', gateways: [] }
    updateEditor({ satelliteConfigs: [...editor.satelliteConfigs, row] })
    setSatelliteBackup(snapshot)
    setSatelliteDialogKey(key)
    setSatelliteSelection([key])
  }
  const openEditSatelliteConfig = (key: string): void => {
    if (!editor || !editor.satelliteConfigs.some((row) => row.key === key)) return
    setSatelliteBackup(snapshotSatelliteConfigs())
    setSatelliteDialogKey(key)
    setSatelliteSelection([key])
  }
  const closeSatelliteDialog = (save: boolean): void => {
    if (!save && editor && satelliteBackup) updateEditor({ satelliteConfigs: satelliteBackup })
    setSatelliteBackup(null)
    setSatelliteDialogKey(null)
  }
  const removeSelectedSatelliteConfigs = (): void => {
    if (!editor || satelliteSelection.length === 0) return
    const removed = new Set(satelliteSelection)
    updateEditor({ satelliteConfigs: editor.satelliteConfigs.filter((row) => !removed.has(row.key)) })
    setSatelliteSelection([])
  }
  const moveSelectedSatelliteConfig = (delta: -1 | 1): void => {
    if (!editor || satelliteSelection.length !== 1) return
    const index = editor.satelliteConfigs.findIndex((row) => row.key === satelliteSelection[0])
    const target = index + delta
    if (index < 0 || target < 0 || target >= editor.satelliteConfigs.length) return
    const next = [...editor.satelliteConfigs]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    updateEditor({ satelliteConfigs: next })
  }
  const addSatelliteRootCa = (): void => {
    if (!editor) return
    const next = [...editor.satelliteRootCas, '']
    updateEditor({ satelliteRootCas: next })
    setSatelliteRootCaSelection([String(next.length - 1)])
  }
  const updateSatelliteRootCa = (index: number, value: string): void => {
    if (!editor) return
    updateEditor({ satelliteRootCas: editor.satelliteRootCas.map((item, itemIndex) => itemIndex === index ? value : item) })
  }
  const removeSelectedSatelliteRootCas = (): void => {
    if (!editor || satelliteRootCaSelection.length === 0) return
    const removed = new Set(satelliteRootCaSelection.map(Number).filter((index) => Number.isInteger(index) && index >= 0))
    updateEditor({ satelliteRootCas: editor.satelliteRootCas.filter((_, index) => !removed.has(index)) })
    setSatelliteRootCaSelection([])
  }
  const updateSatelliteConfig = (key: string, patch: Partial<SatelliteConfigRow>): void => {
    if (!editor) return
    updateEditor({ satelliteConfigs: editor.satelliteConfigs.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }
  const addSatelliteGateway = (configKey: string): void => {
    if (!editor) return
    updateEditor({
      satelliteConfigs: editor.satelliteConfigs.map((row) => row.key === configKey
        ? { ...row, gateways: [...row.gateways, { key: `satgw-${Date.now()}-${Math.random()}`, name: '', type: 'fqdn' as const, address: '', priority: '1', ipv6Preferred: false }] }
        : row)
    })
  }

  const updateSatelliteGateway = (configKey: string, gatewayKey: string, patch: Partial<SatelliteGatewayRow>): void => {
    if (!editor) return
    updateEditor({
      satelliteConfigs: editor.satelliteConfigs.map((row) => row.key === configKey
        ? { ...row, gateways: row.gateways.map((gateway) => (gateway.key === gatewayKey ? { ...gateway, ...patch } : gateway)) }
        : row)
    })
  }

  const removeSatelliteGateway = (configKey: string, gatewayKey: string): void => {
    if (!editor) return
    updateEditor({
      satelliteConfigs: editor.satelliteConfigs.map((row) => row.key === configKey
        ? { ...row, gateways: row.gateways.filter((gateway) => gateway.key !== gatewayKey) }
        : row)
    })
  }

  const satelliteDialogConfig = editor && satelliteDialogKey ? editor.satelliteConfigs.find((row) => row.key === satelliteDialogKey) ?? null : null

  const satelliteTab = editor ? (
    <>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Satellite' : '卫星'}</legend>
        <div className="cwui-acl-help">{isEnglish ? 'Optional. Configure trusted root CAs and client certificate issuance; satellite device configurations are preserved.' : '可选。配置受信任根 CA 与客户端证书签发；卫星设备配置会原样保留。'}</div>
        <CwFormRow label={isEnglish ? 'Trusted Root CAs' : '受信任根 CA'}>
          <div className="cwui-gp-sat-panel">
            <CwGrid
              groups={[{ columns: [
                { key: 'name', label: isEnglish ? 'TRUSTED ROOT CA' : '受信任根 CA', render: (row: { key: string; name: string }) => {
                  const index = Number(row.key)
                  return (
                    <select id={`cw-gp-portal-satellite-rootca-${index}`} className="cwui-select" value={row.name} onChange={(event) => updateSatelliteRootCa(index, event.target.value)}>
                      <option value="">{isEnglish ? 'Select a certificate...' : '请选择证书...'}</option>
                      {row.name && !certificates.includes(row.name) ? <option value={row.name}>{row.name}</option> : null}
                      {certificates.map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                  )
                } }
              ] }]}
              rows={editor.satelliteRootCas.map((name, index) => ({ key: String(index), name }))}
              rowKey={(row) => row.key}
              selectedKeys={satelliteRootCaSelection}
              onSelectKeys={setSatelliteRootCaSelection}
              isEnglish={isEnglish}
              wrapHeaders
            />
            <div className="cwui-gp-grid-toolbar">
              <button type="button" className="cwui-btn" onClick={addSatelliteRootCa}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
              <button type="button" className="cwui-btn" onClick={removeSelectedSatelliteRootCas} disabled={satelliteRootCaSelection.length === 0}><CircleMinus size={12} />{isEnglish ? 'Delete' : '删除'}</button>
            </div>
          </div>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Client Certificate' : '客户端证书'}>
          <select id="cw-gp-portal-satellite-mode" className="cwui-select" value={editor.satelliteClientCertMode} onChange={(event) => updateEditor({ satelliteClientCertMode: event.target.value === 'scep' ? 'scep' : 'local' })}>
            <option value="local">{isEnglish ? 'Local Certificate' : '本地证书'}</option>
            <option value="scep">SCEP</option>
          </select>
        </CwFormRow>
        {editor.satelliteClientCertMode === 'local' ? (
          <>
            <CwFormRow label={isEnglish ? 'Issuing Certificate' : '签发证书'}>
              <select id="cw-gp-portal-satellite-issuing" className="cwui-select" value={editor.satelliteIssuingCert} onChange={(event) => updateEditor({ satelliteIssuingCert: event.target.value })}>
                <option value="">{isEnglish ? 'Not set (optional)' : '未设置（可选）'}</option>
                {certificates.map((name) => <option key={name} value={name}>{name}</option>)}
                {editor.satelliteIssuingCert && !certificates.includes(editor.satelliteIssuingCert) ? <option value={editor.satelliteIssuingCert}>{editor.satelliteIssuingCert}</option> : null}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'OCSP Responder' : 'OCSP 响应器'}>
              <input id="cw-gp-portal-satellite-ocsp" className="cwui-input" value={editor.satelliteOcspResponder} spellCheck={false} onChange={(event) => updateEditor({ satelliteOcspResponder: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Validity Period (days)' : '有效期（天）'}>
              <input id="cw-gp-portal-satellite-lifetime" className="cwui-input" value={editor.satelliteCertLifetime} spellCheck={false} placeholder="7" onChange={(event) => updateEditor({ satelliteCertLifetime: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Certificate Renewal Period (days)' : '证书续订周期（天）'}>
              <input id="cw-gp-portal-satellite-renewal" className="cwui-input" value={editor.satelliteCertRenewal} spellCheck={false} placeholder="3" onChange={(event) => updateEditor({ satelliteCertRenewal: event.target.value })} />
            </CwFormRow>
          </>
        ) : (
          <>
            <CwFormRow label={isEnglish ? 'SCEP URL' : 'SCEP 地址'}>
              <input id="cw-gp-portal-satellite-scep" className="cwui-input" value={editor.satelliteScep} spellCheck={false} onChange={(event) => updateEditor({ satelliteScep: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Certificate Renewal Period (days)' : '证书续订周期（天）'}>
              <input id="cw-gp-portal-satellite-scep-renewal" className="cwui-input" value={editor.satelliteScepRenewal} spellCheck={false} placeholder="3" onChange={(event) => updateEditor({ satelliteScepRenewal: event.target.value })} />
            </CwFormRow>
          </>
        )}
      </fieldset>
      <div className="cwui-section-title">{isEnglish ? 'Satellite Configurations' : '卫星配置'}</div>
      <div className="cwui-gp-sat-panel">
        <CwGrid
          groups={[{ columns: [
            { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 180, render: (row: SatelliteConfigRow) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEditSatelliteConfig(row.key) }}>{row.name || (isEnglish ? '(unnamed)' : '（未命名）')}</button> },
            { key: 'refresh', label: isEnglish ? 'CONFIGURATION REFRESH INTERVAL (HOURS)' : '配置刷新间隔（小时）', width: 170, render: (row: SatelliteConfigRow) => row.refreshInterval || '24' },
            { key: 'hostname', label: isEnglish ? 'SATELLITE HOSTNAME' : '卫星主机名', width: 150, render: () => '—' },
            { key: 'serial', label: isEnglish ? 'SERIAL NUMBER' : '序列号', width: 170, render: (row: SatelliteConfigRow) => row.devices || '—' },
            { key: 'gateways', label: isEnglish ? 'EXTERNAL GATEWAYS' : '外部网关', width: 180, render: (row: SatelliteConfigRow) => row.gateways.map((gateway) => gateway.name).filter(Boolean).join(', ') || '—' },
            { key: 'priority', label: isEnglish ? 'ROUTING PRIORITY' : '路由优先级', width: 130, render: (row: SatelliteConfigRow) => row.gateways.map((gateway) => gateway.priority).filter(Boolean).join(', ') || '—' }
          ] }]}
          rows={editor.satelliteConfigs}
          rowKey={(row) => row.key}
          selectedKeys={satelliteSelection}
          onSelectKeys={setSatelliteSelection}
          isEnglish={isEnglish}
          wrapHeaders
        />
        <div className="cwui-gp-grid-toolbar">
          <button type="button" className="cwui-btn" onClick={openNewSatelliteConfig}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
          <button type="button" className="cwui-btn" onClick={removeSelectedSatelliteConfigs} disabled={satelliteSelection.length === 0}><CircleMinus size={12} />{isEnglish ? 'Delete' : '删除'}</button>
          <button type="button" className="cwui-btn" onClick={() => moveSelectedSatelliteConfig(-1)} disabled={satelliteSelection.length !== 1}><ArrowUp size={12} />{isEnglish ? 'Move Up' : '上移'}</button>
          <button type="button" className="cwui-btn" onClick={() => moveSelectedSatelliteConfig(1)} disabled={satelliteSelection.length !== 1}><ArrowDown size={12} />{isEnglish ? 'Move Down' : '下移'}</button>
        </div>
      </div>
      {satelliteDialogConfig ? (
        <CwDialog
          title={isEnglish ? 'GlobalProtect Satellite' : 'GlobalProtect 卫星'}
          isEnglish={isEnglish}
          onCancel={() => closeSatelliteDialog(false)}
          onConfirm={() => closeSatelliteDialog(true)}
          confirmDisabled={!satelliteDialogConfig.name.trim()}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-gp-portal-satellite-config-name" className="cwui-input" value={satelliteDialogConfig.name} spellCheck={false} onChange={(event) => updateSatelliteConfig(satelliteDialogConfig.key, { name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Configuration Refresh Interval (Hours)' : '配置刷新间隔（小时）'}>
              <input id="cw-gp-portal-satellite-config-refresh" className="cwui-input" value={satelliteDialogConfig.refreshInterval} spellCheck={false} placeholder="24" onChange={(event) => updateSatelliteConfig(satelliteDialogConfig.key, { refreshInterval: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Enrollment User/User Group' : '注册用户/用户组'}>
              <CwTagInput value={satelliteDialogConfig.sourceUsers.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(sourceUsers) => updateSatelliteConfig(satelliteDialogConfig.key, { sourceUsers: sourceUsers.join(', ') })} placeholder="any, user1, ..." isEnglish={isEnglish} inputId="cw-gp-portal-satellite-config-source" exclusiveAny />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Serial Number' : '序列号'}>
              <CwTagInput value={satelliteDialogConfig.devices.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)} onChange={(devices) => updateSatelliteConfig(satelliteDialogConfig.key, { devices: devices.join(', ') })} placeholder={isEnglish ? 'Uppercase hex serial numbers' : '大写十六进制序列号'} isEnglish={isEnglish} inputId="cw-gp-portal-satellite-config-devices" />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Gateways' : '网关'}>
              <div className="cwui-sat-config-gateways">
                {satelliteDialogConfig.gateways.length === 0 ? (
                  <div className="cwui-acl-help">{isEnglish ? 'No gateways for this satellite configuration.' : '此卫星配置尚未添加网关。'}</div>
                ) : satelliteDialogConfig.gateways.map((gateway, gatewayIndex) => (
                  <div className="cwui-check-row" key={gateway.key}>
                    <input id={`cw-gp-portal-satellite-gw-name-${gatewayIndex}`} className="cwui-input" placeholder={isEnglish ? 'Name' : '名称'} value={gateway.name} spellCheck={false} onChange={(event) => updateSatelliteGateway(satelliteDialogConfig.key, gateway.key, { name: event.target.value })} />
                    <select id={`cw-gp-portal-satellite-gw-type-${gatewayIndex}`} className="cwui-select" value={gateway.type} onChange={(event) => updateSatelliteGateway(satelliteDialogConfig.key, gateway.key, { type: event.target.value as SatelliteGatewayRow['type'] })}>
                      <option value="fqdn">FQDN</option>
                      <option value="ipv4">IPv4</option>
                      <option value="ipv6">IPv6</option>
                    </select>
                    <input id={`cw-gp-portal-satellite-gw-address-${gatewayIndex}`} className="cwui-input" placeholder={isEnglish ? 'Address' : '地址'} value={gateway.address} spellCheck={false} onChange={(event) => updateSatelliteGateway(satelliteDialogConfig.key, gateway.key, { address: event.target.value })} />
                    <input id={`cw-gp-portal-satellite-gw-priority-${gatewayIndex}`} className="cwui-input" placeholder={isEnglish ? 'Priority' : '优先级'} value={gateway.priority} spellCheck={false} onChange={(event) => updateSatelliteGateway(satelliteDialogConfig.key, gateway.key, { priority: event.target.value })} />
                    <label className="cwui-check"><input id={`cw-gp-portal-satellite-gw-ipv6-${gatewayIndex}`} type="checkbox" checked={gateway.ipv6Preferred} onChange={(event) => updateSatelliteGateway(satelliteDialogConfig.key, gateway.key, { ipv6Preferred: event.target.checked })} /><span>{isEnglish ? 'IPv6 Preferred' : 'IPv6 优先'}</span></label>
                    <button type="button" className="cwui-btn" onClick={() => removeSatelliteGateway(satelliteDialogConfig.key, gateway.key)}>{isEnglish ? 'Remove' : '移除'}</button>
                  </div>
                ))}
                <div><button type="button" className="cwui-btn" onClick={() => addSatelliteGateway(satelliteDialogConfig.key)}>{isEnglish ? 'Add Satellite Gateway' : '添加卫星网关'}</button></div>
              </div>
            </CwFormRow>
          </div>
        </CwDialog>
      ) : null}
    </>
  ) : null

  const addClientRootCa = (): void => {
    if (!editor) return
    const nextIndex = editor.clientConfigRootCas.length
    updateEditor({ clientConfigRootCas: [...editor.clientConfigRootCas, { name: '', installInCertStore: false }] })
    setAgentRootCaSelection([String(nextIndex)])
  }

  const updateClientRootCa = (index: number, patch: { name?: string; installInCertStore?: boolean }): void => {
    if (!editor) return
    updateEditor({ clientConfigRootCas: editor.clientConfigRootCas.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)) })
  }

  const removeSelectedRootCas = (): void => {
    if (!editor || agentRootCaSelection.length === 0) return
    const removed = new Set(agentRootCaSelection.map(Number).filter((index) => Number.isInteger(index) && index >= 0))
    updateEditor({ clientConfigRootCas: editor.clientConfigRootCas.filter((_, index) => !removed.has(index)) })
    setAgentRootCaSelection([])
  }

  const createClientConfigRow = (): PortalClientConfigRow => ({
    key: nextPortalRowKey('client-config'),
    name: '',
    os: 'Any',
    refreshConfig: true,
    internalHostIp: '',
    internalHostHostname: '',
    internalHostV6Ip: '',
    internalHostV6Hostname: '',
    mdmAddress: '',
    mdmPort: '443',
    thirdPartyVpnClients: '',
    externalCutoffTime: '5',
    internalGateways: [],
    externalGateways: [],
    authOverrideGenerateCookie: false,
    authOverrideAcceptCookie: false,
    authOverrideLifetimeUnit: 'hours',
    authOverrideLifetimeValue: '',
    authOverrideCert: '',
    agentUiPasscodeSet: false,
    agentUiPasscode: '',
    agentUiPasscodeClear: false,
    agentUiUninstallPasswordSet: false,
    agentUiUninstallPassword: '',
    agentUiUninstallPasswordClear: false,
    agentUiOverrideTimeout: '',
    agentUiMaxOverrides: '',
    agentUiWelcomePage: '',
    customRegistryKeys: [],
    customPlists: [],
    hipCollectData: true,
    hipMaxWaitTime: '20',
    hipCertProfile: '',
    hipWinRegistryKeys: [],
    hipMacPlists: [],
    hipWinProcesses: '',
    hipMacProcesses: '',
    hipLinuxProcesses: '',
    hipExclusionCategories: [],
    gpAppConfigs: [],
    machineAccountWithSerial: '',
    clientCertificateMode: '',
    clientCertificate: '',
    saveUserCredentials: '1',
    portal2fa: false,
    internalGateway2fa: false,
    autoDiscoveryExternalGateway2fa: false,
    manualOnlyGateway2fa: false,
    sourceUser: '',
    certificateProfile: ''
  })

  const afterConfigSelectionSet = (keys: string[]): void => {
    setAgentConfigSelection(keys)
  }

  const openClientConfigDetail = (row: PortalClientConfigRow, isNew: boolean): void => {
    setClientConfigDetail({ row, isNew })
  }

  const startAddClientConfig = (): void => {
    openClientConfigDetail(createClientConfigRow(), true)
  }

  const saveClientConfigDetail = (row: PortalClientConfigRow): void => {
    if (!editor || !clientConfigDetail) return
    if (clientConfigDetail.isNew) {
      updateEditor({ clientConfigRows: [...editor.clientConfigRows, row] })
    } else {
      updateEditor({ clientConfigRows: editor.clientConfigRows.map((item) => (item.key === row.key ? row : item)) })
    }
    setAgentConfigSelection([row.key])
    setClientConfigDetail(null)
  }

  const cloneSelectedClientConfig = (): void => {
    if (!editor || agentConfigSelection.length !== 1) return
    const source = editor.clientConfigRows.find((row) => row.key === agentConfigSelection[0])
    if (!source) return
    const clone: PortalClientConfigRow = {
      ...source,
      key: nextPortalRowKey('client-config'),
      name: uniqueCopyName(source.name, editor.clientConfigRows.map((row) => row.name).filter(Boolean), 31)
    }
    openClientConfigDetail(clone, true)
  }

  const removeSelectedClientConfigs = async (): Promise<void> => {
    if (!editor || agentConfigSelection.length === 0) return
    const removed = new Set(agentConfigSelection)
    const labels = editor.clientConfigRows.filter((row) => removed.has(row.key)).map((row) => row.name.trim()).filter(Boolean)
    const ok = await confirm({
      title: isEnglish ? 'Delete Client Configuration' : '删除客户端配置',
      message: labels.length === 1
        ? isEnglish ? `Delete client configuration “${labels[0]}”?` : `确定删除客户端配置“${labels[0]}”吗？`
        : isEnglish ? `Delete ${labels.length} selected client configurations?` : `确定删除选中的 ${labels.length} 条客户端配置吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['The change is written to the candidate configuration when the portal is saved.'] : ['保存门户时会写入候选配置。'],
      danger: true
    })
    if (!ok) return
    updateEditor({ clientConfigRows: editor.clientConfigRows.filter((row) => !removed.has(row.key)) })
    setAgentConfigSelection([])
  }

  const selectedConfigIndex = editor ? editor.clientConfigRows.findIndex((row) => row.key === agentConfigSelection[0]) : -1
  const singleConfigSelected = agentConfigSelection.length === 1 && selectedConfigIndex >= 0

  const moveSelectedClientConfig = (delta: -1 | 1): void => {
    if (!editor || !singleConfigSelected) return
    const target = selectedConfigIndex + delta
    if (target < 0 || target >= editor.clientConfigRows.length) return
    const next = [...editor.clientConfigRows]
    const [item] = next.splice(selectedConfigIndex, 1)
    next.splice(target, 0, item)
    updateEditor({ clientConfigRows: next })
    setAgentConfigSelection([item.key])
  }

  const openClientDetailFromRow = (row: PortalClientConfigRow): void => {
    openClientConfigDetail(row, false)
  }

  const clientConfigColumns = [
    {
      key: 'name',
      label: isEnglish ? 'CONFIGS' : '配置',
      width: 120,
      render: (row: PortalClientConfigRow) => (
        <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openClientDetailFromRow(row) }}>{row.name || '—'}</button>
      )
    },
    {
      key: 'sourceUser',
      label: isEnglish ? 'USER/USER GROUP' : '用户/用户组',
      width: 130,
      render: (row: PortalClientConfigRow) => row.sourceUser || 'any'
    },
    { key: 'os', label: 'OS', width: 80, render: (row: PortalClientConfigRow) => row.os || '—' },
    {
      key: 'externalGateways',
      label: isEnglish ? 'EXTERNAL GATEWAYS' : '外部网关',
      width: 160,
      render: (row: PortalClientConfigRow) => row.externalGateways.map((gateway) => gateway.name).filter(Boolean).join(', ') || '—'
    },
    {
      key: 'clientCertificate',
      label: isEnglish ? 'CLIENT CERTIFICATE' : '客户端证书',
      width: 110,
      render: (row: PortalClientConfigRow) => {
        if (row.clientCertificateMode === 'local') return row.clientCertificate || (isEnglish ? 'Local' : '本地')
        if (row.clientCertificateMode === 'scep') return 'SCEP'
        return isEnglish ? 'None' : '无'
      }
    }
  ]

  const rootCaRows = editor ? editor.clientConfigRootCas.map((row, index) => ({ key: String(index), ...row })) : []
  const rootCaColumns = [
    {
      key: 'name',
      label: isEnglish ? 'TRUSTED ROOT CA' : '受信任根 CA',
      width: 150,
      render: (row: { key: string; name: string; installInCertStore: boolean }) => (
        <select
          id={`cw-gp-portal-agent-rootca-name-${row.key}`}
          className="cwui-select"
          value={row.name}
          onChange={(event) => updateClientRootCa(Number(row.key), { name: event.target.value })}
        >
          <option value="">{isEnglish ? 'Select a certificate...' : '请选择证书...'}</option>
          {certificates.map((name) => <option key={name} value={name}>{name}</option>)}
          {row.name && !certificates.includes(row.name) ? <option value={row.name}>{row.name}</option> : null}
        </select>
      )
    },
    {
      key: 'installInCertStore',
      label: isEnglish ? 'INSTALL IN LOCAL ROOT CERTIFICATE STORE' : '安装到本地根证书存储',
      width: 150,
      render: (row: { key: string; name: string; installInCertStore: boolean }) => (
        <input
          id={`cw-gp-portal-agent-rootca-install-${row.key}`}
          type="checkbox"
          checked={row.installInCertStore}
          onChange={(event) => updateClientRootCa(Number(row.key), { installInCertStore: event.target.checked })}
        />
      )
    }
  ]

  const agentTab = editor ? (
    <>
      <fieldset className="cwui-fieldset cwui-agent-panel">
        <legend>Agent</legend>
        <div className="cwui-agent-config-grid">
          <CwGrid
            groups={[{ columns: clientConfigColumns }]}
            rows={editor.clientConfigRows}
            rowKey={(row) => row.key}
            selectedKeys={agentConfigSelection}
            onSelectKeys={afterConfigSelectionSet}
            loading={loading}
            isEnglish={isEnglish}
          />
          <div className="cwui-agent-toolbar" role="toolbar" aria-label={isEnglish ? 'Client configuration actions' : '客户端配置操作'}>
            <button type="button" className="cwui-agent-tbtn" onClick={startAddClientConfig}><CirclePlus size={13} aria-hidden="true" />{isEnglish ? 'Add' : '添加'}</button>
            <button type="button" className="cwui-agent-tbtn" onClick={() => void removeSelectedClientConfigs()} disabled={agentConfigSelection.length === 0}><CircleMinus size={13} aria-hidden="true" />{isEnglish ? 'Delete' : '删除'}</button>
            <button type="button" className="cwui-agent-tbtn" onClick={cloneSelectedClientConfig} disabled={!singleConfigSelected}><Copy size={13} aria-hidden="true" />{isEnglish ? 'Clone' : '克隆'}</button>
            <button type="button" className="cwui-agent-tbtn" onClick={() => moveSelectedClientConfig(-1)} disabled={!singleConfigSelected || selectedConfigIndex === 0}><ArrowUp size={13} aria-hidden="true" />{isEnglish ? 'Move Up' : '上移'}</button>
            <button type="button" className="cwui-agent-tbtn" onClick={() => moveSelectedClientConfig(1)} disabled={!singleConfigSelected || selectedConfigIndex >= editor.clientConfigRows.length - 1}><ArrowDown size={13} aria-hidden="true" />{isEnglish ? 'Move Down' : '下移'}</button>
          </div>
        </div>
        <div className="cwui-agent-lower">
          <div className="cwui-agent-rootca">
            <div className="cwui-agent-rootca-grid">
              <CwGrid
                groups={[{ columns: rootCaColumns }]}
                rows={rootCaRows}
                rowKey={(row) => row.key}
                selectedKeys={agentRootCaSelection}
                onSelectKeys={setAgentRootCaSelection}
                isEnglish={isEnglish}
                wrapHeaders
              />
            </div>
            <div className="cwui-agent-toolbar" role="toolbar" aria-label={isEnglish ? 'Trusted root CA actions' : '受信任根 CA 操作'}>
              <button type="button" className="cwui-agent-tbtn" onClick={addClientRootCa}><CirclePlus size={13} aria-hidden="true" />{isEnglish ? 'Add' : '添加'}</button>
              <button type="button" className="cwui-agent-tbtn" onClick={removeSelectedRootCas} disabled={agentRootCaSelection.length === 0}><CircleMinus size={13} aria-hidden="true" />{isEnglish ? 'Delete' : '删除'}</button>
            </div>
          </div>
          <div className="cwui-agent-override">
            <CwFormRow label={isEnglish ? 'Agent User Override Key' : 'Agent 用户覆盖密钥'}>
              <input
                id="cw-gp-portal-agent-override-key"
                className="cwui-input"
                type="password"
                maxLength={4}
                value={editor.clientAgentOverrideKey}
                spellCheck={false}
                autoComplete="off"
                disabled={editor.clientAgentOverrideKeyClear}
                placeholder={editor.clientAgentOverrideKeySet ? (isEnglish ? 'Set (encrypted); leave blank to keep' : '已设置（加密）；留空保持不变') : (isEnglish ? 'Optional; 1–4 characters' : '可选；1–4 个字符')}
                onChange={(event) => { updateEditor({ clientAgentOverrideKey: event.target.value }); setAgentOverrideConfirm('') }}
              />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Confirm Agent User Override Key' : '确认 Agent 用户覆盖密钥'}>
              <input
                id="cw-gp-portal-agent-override-confirm"
                className="cwui-input"
                type="password"
                maxLength={4}
                value={agentOverrideConfirm}
                spellCheck={false}
                autoComplete="off"
                disabled={editor.clientAgentOverrideKeyClear || !editor.clientAgentOverrideKey.trim()}
                placeholder={isEnglish ? 'Re-enter the key' : '再次输入密钥'}
                onChange={(event) => setAgentOverrideConfirm(event.target.value)}
              />
            </CwFormRow>
            {editor.clientAgentOverrideKeySet ? (
              <CwFormRow label="">
                <label className="cwui-check">
                  <input
                    id="cw-gp-portal-agent-override-clear"
                    type="checkbox"
                    checked={editor.clientAgentOverrideKeyClear}
                    onChange={(event) => {
                      const checked = event.target.checked
                      updateEditor(checked ? { clientAgentOverrideKeyClear: true, clientAgentOverrideKey: '' } : { clientAgentOverrideKeyClear: false })
                      if (checked) setAgentOverrideConfirm('')
                    }}
                  />
                  <span>{isEnglish ? 'Clear Existing Override Key' : '清除现有覆盖密钥'}</span>
                </label>
              </CwFormRow>
            ) : null}
          </div>
        </div>
      </fieldset>
    </>
  ) : null

  const addCustomCheckRow = (kind: 'mac' | 'windows'): void => {
    if (!editor) return
    const row: PortalCustomCheckRow = { key: nextPortalRowKey(kind === 'mac' ? 'custom-mac' : 'custom-windows'), name: '', value: '' }
    updateEditor(kind === 'mac'
      ? { customChecksMac: [...editor.customChecksMac, row] }
      : { customChecksWindows: [...editor.customChecksWindows, row] })
  }

  const updateCustomCheckRow = (kind: 'mac' | 'windows', key: string, value: string): void => {
    if (!editor) return
    if (kind === 'mac') updateEditor({ customChecksMac: editor.customChecksMac.map((row) => row.key === key ? { ...row, value } : row) })
    else updateEditor({ customChecksWindows: editor.customChecksWindows.map((row) => row.key === key ? { ...row, value } : row) })
  }

  const updateCustomCheckRowName = (kind: 'mac' | 'windows', key: string, name: string): void => {
    if (!editor) return
    if (kind === 'mac') updateEditor({ customChecksMac: editor.customChecksMac.map((row) => row.key === key ? { ...row, name } : row) })
    else updateEditor({ customChecksWindows: editor.customChecksWindows.map((row) => row.key === key ? { ...row, name } : row) })
  }

  const removeCustomCheckRow = (kind: 'mac' | 'windows', key: string): void => {
    if (!editor) return
    if (kind === 'mac') updateEditor({ customChecksMac: editor.customChecksMac.filter((row) => row.key !== key) })
    else updateEditor({ customChecksWindows: editor.customChecksWindows.filter((row) => row.key !== key) })
  }

  const dataTab = editor ? (
    <>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Certificate Profile for Configuration Selection' : '用于配置选择的证书配置文件'}</legend>
        <CwFormRow label={isEnglish ? 'Certificate Profile' : '证书配置文件'}>
          <select id="cw-gp-portal-data-cert-profile" className="cwui-select" value={editor.dataCollectionCertProfile} onChange={(event) => updateEditor({ dataCollectionCertProfile: event.target.value })}>
            <option value="">{isEnglish ? 'None' : '无'}</option>
            {certificateProfiles.map((name) => <option key={name} value={name}>{name}</option>)}
            {editor.dataCollectionCertProfile && !certificateProfiles.includes(editor.dataCollectionCertProfile) ? <option value={editor.dataCollectionCertProfile}>{editor.dataCollectionCertProfile}</option> : null}
          </select>
        </CwFormRow>
      </fieldset>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Custom Checks' : '自定义检查'}</legend>
        <div className="cwui-dialog-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={dataCheckTab === 'mac'} className={`cwui-dialog-tab ${dataCheckTab === 'mac' ? 'is-active' : ''}`} onClick={() => setDataCheckTab('mac')}>Mac</button>
          <button type="button" role="tab" aria-selected={dataCheckTab === 'windows'} className={`cwui-dialog-tab ${dataCheckTab === 'windows' ? 'is-active' : ''}`} onClick={() => setDataCheckTab('windows')}>Windows</button>
        </div>
        <table className="cwui-auth-grid cwui-custom-check-grid">
          <thead>
            <tr>
              {dataCheckTab === 'windows' ? <th>{isEnglish ? 'Registry Key' : '注册表键'}</th> : null}
              <th>{dataCheckTab === 'mac' ? (isEnglish ? 'Plist Key' : 'Plist 键') : (isEnglish ? 'Registry Value' : '注册表值')}</th>
              <th style={{ width: 70 }} />
            </tr>
          </thead>
          <tbody>
            {(dataCheckTab === 'mac' ? editor.customChecksMac : editor.customChecksWindows).length === 0 ? (
              <tr><td colSpan={dataCheckTab === 'windows' ? 3 : 2} className="cwui-acl-help">{isEnglish ? 'No custom checks configured.' : '尚未配置自定义检查。'}</td></tr>
            ) : (dataCheckTab === 'mac' ? editor.customChecksMac : editor.customChecksWindows).map((row, index) => (
              <tr key={row.key}>
                {dataCheckTab === 'windows' ? <td><input id={`cw-gp-portal-custom-${dataCheckTab}-key-${index}`} className="cwui-input" value={row.name} maxLength={255} spellCheck={false} onChange={(event) => updateCustomCheckRowName(dataCheckTab, row.key, event.target.value)} /></td> : null}
                <td><input id={`cw-gp-portal-custom-${dataCheckTab}-${index}`} className="cwui-input" value={row.value} maxLength={1023} spellCheck={false} onChange={(event) => updateCustomCheckRow(dataCheckTab, row.key, event.target.value)} /></td>
                <td><button type="button" className="cwui-btn" onClick={() => removeCustomCheckRow(dataCheckTab, row.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div><button type="button" className="cwui-btn" onClick={() => addCustomCheckRow(dataCheckTab)}>{isEnglish ? 'Add Check' : '添加检查'}</button></div>
      </fieldset>
    </>
  ) : null

  return (
    <div className="cwui-page cwui-gpportal-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：GlobalProtect 门户编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load GlobalProtect portals: ' : 'GlobalProtect 门户读取失败：'}{error}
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
          title={isEnglish ? 'GlobalProtect Portal Configuration' : 'GlobalProtect 门户配置'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={800}
        >
          <div className="cwui-gpportal-dialog">
            <div className="cwui-vtabs">
              <div className="cwui-vtab-list" role="tablist">
                {TABS.map((tab) => (
                  <button key={tab.key} type="button" role="tab" aria-selected={activeTab === tab.key} className={`cwui-vtab ${activeTab === tab.key ? 'is-active' : ''}`} onClick={() => { setActiveTab(tab.key); setAuthSelection([]) }}>{isEnglish ? tab.en : tab.zh}</button>
                ))}
              </div>
              <div className="cwui-vtab-content">
                {activeTab === 'general' ? <div className="cwui-form">{generalTab}</div> : null}
                {activeTab === 'authentication' ? <div className="cwui-form">{authenticationTab}</div> : null}
                {activeTab === 'clientless' ? <div className="cwui-form">{clientlessTab}</div> : null}
                {activeTab === 'agent' ? <div className="cwui-form">{agentTab}</div> : null}
                {activeTab === 'satellite' ? <div className="cwui-form">{satelliteTab}</div> : null}
                {activeTab === 'data' ? <div className="cwui-form">{dataTab}</div> : null}
                {formError ? <div className="cwui-form-error">{formError}</div> : null}
              </div>
            </div>
          </div>
        </CwDialog>
      ) : null}
      {editor && clientConfigDetail ? (
        <GpClientConfigDetailDialog
          key={`${clientConfigDetail.isNew ? 'new' : 'edit'}:${clientConfigDetail.row.key}`}
          row={clientConfigDetail.row}
          isEnglish={isEnglish}
          certificates={certificates}
          certificateProfiles={certificateProfiles}
          welcomePages={welcomePages}
          onSave={saveClientConfigDetail}
          onCancel={() => setClientConfigDetail(null)}
        />
      ) : null}
      {ticket ? (
        <CwDialog
          title={isEnglish ? 'Generate GlobalProtect Portal - Agent User Override Ticket' : '生成 GlobalProtect 门户 - Agent 用户覆盖票据'}
          isEnglish={isEnglish}
          onCancel={() => setTicket(null)}
          onConfirm={() => void generateTicket()}
          confirmDisabled={ticket.loading}
          confirmLabel={isEnglish ? 'Generate' : '生成'}
          width={440}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Portal Name' : '门户名称'}>
              <input id="cw-gp-portal-ticket-portal" className="cwui-input" value={ticket.portal} disabled />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Request' : '请求'}>
              <div className="cwui-ticket-request">
                <input id="cw-gp-portal-ticket-request1" className="cwui-input" value={ticket.request1} maxLength={4} spellCheck={false} placeholder="1A2F" onChange={(event) => updateTicket({ request1: event.target.value.toUpperCase().replace(/[^0-9A-F]/g, '') })} />
                <span>-</span>
                <input id="cw-gp-portal-ticket-request2" className="cwui-input" value={ticket.request2} maxLength={4} spellCheck={false} placeholder="A123" onChange={(event) => updateTicket({ request2: event.target.value.toUpperCase().replace(/[^0-9A-F]/g, '') })} />
              </div>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Duration (minutes)' : '有效期（分钟）'}>
              <input id="cw-gp-portal-ticket-duration" className="cwui-input" value={ticket.duration} maxLength={5} spellCheck={false} onChange={(event) => updateTicket({ duration: event.target.value.replace(/[^0-9]/g, '') })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Ticket' : '票据'}>
              <input id="cw-gp-portal-ticket-value" className="cwui-input" value={ticket.value} readOnly placeholder={isEnglish ? 'Generated ticket' : '生成的票据'} />
            </CwFormRow>
            <div className="cwui-acl-help">{isEnglish ? 'The portal must be committed, have SSL/TLS, and have at least one client authentication profile before a ticket can be generated.' : '门户需已提交、配置 SSL/TLS 且至少有一个客户端认证配置，才能生成票据。'}</div>
            {ticket.error ? <div className="cwui-form-error">{ticket.error}</div> : null}
          </div>
        </CwDialog>
      ) : null}
      {authEditor ? (
        <CwDialog
          title={isEnglish ? 'Client Authentication' : '客户端认证'}
          isEnglish={isEnglish}
          onCancel={closeAuthEditor}
          onConfirm={saveAuthEditor}
          confirmDisabled={!authEditor.row.name.trim() || !authEditor.row.authProfile || !authEditor.row.os}
          width={600}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-gp-auth-name" className={`cwui-input ${!authEditor.row.name.trim() ? 'is-invalid' : ''}`} value={authEditor.row.name} maxLength={31} spellCheck={false} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, name: event.target.value } })} />
            </CwFormRow>
            <CwFormRow label="OS">
              <select id="cw-gp-auth-os" className="cwui-select" value={authEditor.row.os} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, os: event.target.value } })}>
                {[...new Set([...GP_OS_OPTIONS, authEditor.row.os].filter(Boolean))].map((os) => <option key={os} value={os}>{os}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Authentication Profile' : '认证配置文件'}>
              <select id="cw-gp-auth-profile" className={`cwui-select ${!authEditor.row.authProfile ? 'is-invalid' : ''}`} value={authEditor.row.authProfile} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, authProfile: event.target.value } })}>
                <option value="" />
                {authOptions.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label="">
              <label className="cwui-check"><input type="checkbox" checked={authEditor.row.autoRetrievePasscode} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, autoRetrievePasscode: event.target.checked } })} /><span>{isEnglish ? 'Automatically retrieve passcode from SoftToken application' : '自动从 SoftToken 应用获取动态口令'}</span></label>
            </CwFormRow>
            <CwFormRow label="">
              <label className="cwui-check"><input type="checkbox" checked={authEditor.row.useDefaultBrowser} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, useDefaultBrowser: event.target.checked } })} /><span>{isEnglish ? 'Use default browser' : '使用默认浏览器'}</span></label>
            </CwFormRow>
            <div className="cwui-section-title">{isEnglish ? 'GlobalProtect App Login Screen' : 'GlobalProtect 应用登录界面'}</div>
            <CwFormRow label={isEnglish ? 'Username Label' : '用户名标签'}>
              <input className="cwui-input" value={authEditor.row.usernameLabel ?? ''} maxLength={31} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, usernameLabel: event.target.value } })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Password Label' : '密码标签'}>
              <input className="cwui-input" value={authEditor.row.passwordLabel ?? ''} maxLength={31} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, passwordLabel: event.target.value } })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Authentication Message' : '认证消息'}>
              <input className="cwui-input" value={authEditor.row.authMessage ?? ''} maxLength={256} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, authMessage: event.target.value } })} />
            </CwFormRow>
            <div className="cwui-form-note">{isEnglish ? 'Authentication message can be up to 256 characters.' : '认证消息最多 256 个字符。'}</div>
            <CwFormRow label="">
              <label className="cwui-check"><input type="checkbox" checked={authEditor.row.credentialOrCert === 'yes'} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, credentialOrCert: event.target.checked ? 'yes' : 'no' } })} /><span>{isEnglish ? 'Allow Authentication with User Credentials OR Client Certificate' : '允许使用用户凭据或客户端证书进行认证'}</span></label>
            </CwFormRow>
            {authError ? <div className="cwui-form-error">{authError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
