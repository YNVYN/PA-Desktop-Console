import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Ban,
  CircleMinus,
  CirclePlus,
  FileDown,
  Power,
  X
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
import { panosSupportsFeature } from '../lib/panosVersion'
import { messageOf, unwrap } from '../lib/api'
import {
  applyEditor,
  collectInterfaceInfo,
  defaultEditor,
  isIpLiteral,
  MANUAL_AH_ALGORITHMS,
  MANUAL_AUTH_ALGORITHMS,
  MANUAL_ENCRYPTION_ALGORITHMS,
  readEditor,
  validateManualKeyEditor,
  validGpLocalAddress,
  validIp,
  validRoute,
  type InterfaceAddressInfo,
  type IpsecEditor,
  type IpsecProxyId
} from './IpsecTunnelsPage'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar,
  CwTagInput
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
const WINDOW_OPTIONS = [64, 128, 256, 512, 1024, 2048, 4096]
type DialogTab = 'general' | 'proxyIds'
type ProxyFamily = 'ipv4' | 'ipv6'

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() ?? ''
}

function setBool(parent: XmlElement, tag: string, value: boolean): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = 'yes'
  parent.children.push(node)
}

function validIpOrSubnet(value: string): boolean {
  const [address, prefix, ...rest] = value.split('/')
  if (rest.length > 0 || !address) return false
  if (prefix !== undefined && (!/^\d+$/.test(prefix) || Number(prefix) < 0 || Number(prefix) > (address.includes(':') ? 128 : 32))) return false
  return validIp(address)
}

function uniqueProxyName(rows: IpsecProxyId[]): string {
  const used = new Set(rows.map((row) => row.name.toLowerCase()))
  let index = rows.length + 1
  while (used.has(`proxy-${index}`)) index += 1
  return `proxy-${index}`
}

export function ClassicIpsecTunnelsPage(): JSX.Element {
  const { offline, language, notify, confirm, snapshot } = useApp()
  const transportProxyIdSupported = panosSupportsFeature(snapshot.info?.swVersion, 'ipsec.proxyIdTransport')
  const transportModeSupported = panosSupportsFeature(snapshot.info?.swVersion, 'ipsec.transportMode')
  const isEnglish = language === 'en'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'tunnel' },
      { key: 'ipsec' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/tunnel/ipsec`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [ikeGatewayEntries, setIkeGatewayEntries] = useState<XmlElement[]>([])
  const [tunnelInterfaces, setTunnelInterfaces] = useState<string[]>([])
  const [ikeGateways, setIkeGateways] = useState<string[]>([])
  const [cryptoProfiles, setCryptoProfiles] = useState<string[]>(['default'])
  const [monitorProfiles, setMonitorProfiles] = useState<string[]>([])
  const [interfaceInfo, setInterfaceInfo] = useState<Record<string, InterfaceAddressInfo>>({})
  const [certificates, setCertificates] = useState<string[]>([])
  const [certificateProfiles, setCertificateProfiles] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<IpsecEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<DialogTab>('general')
  const [proxyFamily, setProxyFamily] = useState<ProxyFamily>('ipv4')
  const [proxySelected, setProxySelected] = useState<number[]>([])
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']/network`
        const missingAsEmpty = (errorValue: unknown) => {
          if (isMissingNodeError(errorValue)) return { raw: '' } as { raw: string }
          throw errorValue
        }
        const [result, tunnelIfResult, ikeResult, cryptoResult, monitorResult, allIfResult, certResult, certProfileResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/interface/tunnel/units` })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/ike/gateway` })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/ike/crypto-profiles/ipsec-crypto-profiles` })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/profiles/monitor-profile` })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/interface` })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/certificate' })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/certificate-profile' })).catch(missingAsEmpty)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
        const ifSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }, { key: 'tunnel' }, { key: 'units' }]
        const ikeSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'ike' }, { key: 'gateway' }]
        const cryptoSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'ike' }, { key: 'crypto-profiles' }, { key: 'ipsec-crypto-profiles' }]
        const monitorSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'profiles' }, { key: 'monitor-profile' }]
        const allIfSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }]
        const certificateSteps: PathStep[] = [{ key: 'shared' }, { key: 'certificate' }]
        const certificateProfileSteps: PathStep[] = [{ key: 'shared' }, { key: 'certificate-profile' }]
        const ikeTree = parseConfigResponse(ikeResult.raw, ikeSteps)
        const ikeEntries = (ikeTree?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
        const names = (source: ReturnType<typeof parseConfigResponse>): string[] => (source?.children ?? []).filter((child) => child.tag === 'entry' && child.attributes.name).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
        setTunnelInterfaces(names(parseConfigResponse(tunnelIfResult.raw, ifSteps)))
        setIkeGatewayEntries(ikeEntries)
        setIkeGateways(ikeEntries.map((entry) => entry.attributes.name ?? '').filter(Boolean))
        setCryptoProfiles([...new Set(['default', ...names(parseConfigResponse(cryptoResult.raw, cryptoSteps))])])
        setMonitorProfiles(names(parseConfigResponse(monitorResult.raw, monitorSteps)))
        setInterfaceInfo(collectInterfaceInfo(parseConfigResponse(allIfResult.raw, allIfSteps) ?? emptyElement('interface')))
        setCertificates(names(parseConfigResponse(certResult.raw, certificateSteps)))
        setCertificateProfiles(names(parseConfigResponse(certProfileResult.raw, certificateProfileSteps)))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else {
          setError(messageOf(loadError))
          setEntries([])
        }
        setInterfaceInfo({})
        setCertificates([])
        setCertificateProfiles([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [baseXPath, reloadKey, steps])

  const ikeInfo = useMemo(() => {
    const map = new Map<string, { iface: string; localIp: string; peer: string }>()
    for (const entry of ikeGatewayEntries) {
      const local = entry.children.find((child) => child.tag === 'local-address')
      const peer = entry.children.find((child) => child.tag === 'peer-address')
      map.set(entry.attributes.name ?? '', {
        iface: readText(local, 'interface'),
        localIp: readText(local, 'ip'),
        peer: readText(peer, 'ip') || readText(peer, 'fqdn') || ''
      })
    }
    return map
  }, [ikeGatewayEntries])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
    return sorted.map((entry) => {
      const name = entry.attributes.name ?? ''
      const data = readEditor(entry)
      const ike = ikeInfo.get(data.ikeGateway)
      return { entry, name, data, ike }
    }).filter((row) => {
      if (!needle) return true
      return [row.name, row.data.tunnelInterface, row.data.ikeGateway, row.data.manualPeer, row.data.satellitePortal, row.ike?.peer ?? '', row.data.cryptoProfile, row.data.comment]
        .join(' ').toLowerCase().includes(needle)
    })
  }, [entries, ikeInfo, query])

  const selectedEntries = useMemo(() => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')), [entries, selectedKeys])
  const hasSelection = selectedEntries.length > 0
  const allSelectedDisabled = hasSelection && selectedEntries.every((entry) => readEditor(entry).disabled)
  const allSelectedEnabled = hasSelection && selectedEntries.every((entry) => !readEditor(entry).disabled)

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultEditor(), entry: null })
    setDialogTab('general')
    setProxyFamily('ipv4')
    setProxySelected([])
    setShowAdvanced(false)
    setFormError('')
    setDirty(false)
  }
  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    const data = readEditor(entry)
    setEditor({ isNew: false, originalName: name, name, ...data, entry: cloneElement(entry) })
    setDialogTab('general')
    setProxyFamily('ipv4')
    setProxySelected([])
    setShowAdvanced(
      !data.antiReplay || data.antiReplayWindow !== '1024' || data.copyTos || data.greEncapsulation ||
      data.ipsecMode !== 'tunnel' || data.monitorEnabled
    )
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<IpsecEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const updateProxy = (index: number, patch: Partial<IpsecProxyId>): void => {
    if (!editor) return
    updateEditor({ proxyIds: editor.proxyIds.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)) })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this IPSec tunnel will be lost on close.' : '当前 IPSec 隧道的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const requiredMissing = (candidate: IpsecEditor): boolean => !candidate.name.trim() || (candidate.choice === 'auto-key' && (!candidate.tunnelInterface || !candidate.ikeGateway || !candidate.cryptoProfile)) || (candidate.choice === 'global-protect-satellite' && (!candidate.tunnelInterface || !candidate.satellitePortal.trim() || !candidate.gpLocalInterface))

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a tunnel name.' : '请输入隧道名称。')
      return
    }
    if (!/^[A-Za-z][A-Za-z0-9._-]*$/.test(name) || name.length > 63) {
      setFormError(isEnglish ? 'Tunnel name must start with a letter and contain 1–63 letters, numbers, dots, underscores or hyphens.' : '隧道名称需以字母开头，1–63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'An IPSec tunnel with this name already exists.' : '已存在同名 IPSec 隧道。')
      return
    }
    if (editor.choice === 'manual-key') {
      const manualError = validateManualKeyEditor(editor, isEnglish, tunnelInterfaces, allInterfaceNames)
      if (manualError) {
        setFormError(manualError)
        return
      }
    }
    if (editor.choice === 'auto-key') {
      if (!editor.tunnelInterface) {
        setFormError(isEnglish ? 'Select a tunnel interface.' : '请选择隧道接口。')
        return
      }
      if (tunnelInterfaces.length > 0 && !tunnelInterfaces.includes(editor.tunnelInterface)) {
        setFormError(isEnglish ? 'Select a tunnel interface that exists on this device.' : '请选择设备上已存在的隧道接口。')
        return
      }
      if (!editor.ikeGateway) {
        setFormError(isEnglish ? 'Select an IKE gateway.' : '请选择 IKE 网关。')
        return
      }
      if (ikeGateways.length > 0 && !ikeGateways.includes(editor.ikeGateway)) {
        setFormError(isEnglish ? 'Select an IKE gateway that exists on this device.' : '请选择设备上已存在的 IKE 网关。')
        return
      }
      if (!editor.cryptoProfile) {
        setFormError(isEnglish ? 'Select an IPSec crypto profile.' : '请选择 IPSec 加密配置文件。')
        return
      }
      if (!WINDOW_OPTIONS.map(String).includes(editor.antiReplayWindow)) {
        setFormError(isEnglish ? 'Select a valid anti-replay window.' : '请选择有效的反重放窗口大小。')
        return
      }
      if (editor.monitorEnabled) {
        if (!editor.monitorDestination || !validIp(editor.monitorDestination.trim())) {
          setFormError(isEnglish ? 'Enter a valid destination IP for tunnel monitoring.' : '请填写有效的隧道监控目标 IP 地址。')
          return
        }
        if (!editor.monitorProfile) {
          setFormError(isEnglish ? 'Select a tunnel monitor profile.' : '请选择隧道监控配置文件。')
          return
        }
        if (monitorProfiles.length > 0 && !monitorProfiles.includes(editor.monitorProfile)) {
          setFormError(isEnglish ? 'Select a tunnel monitor profile that exists on this device.' : '请选择设备上已存在的隧道监控配置文件。')
          return
        }
      }
      const proxyNames = new Set<string>()
      for (const proxy of editor.proxyIds) {
        const proxyName = proxy.name.trim()
        if (!proxyName) {
          setFormError(isEnglish ? 'Enter a name for every proxy ID.' : '请为每条 Proxy ID 填写名称。')
          return
        }
        if (!/^[A-Za-z][A-Za-z0-9._-]*$/.test(proxyName) || proxyName.length > 31) {
          setFormError(isEnglish ? 'Proxy ID names must start with a letter and be at most 31 letters, numbers, dots, underscores or hyphens.' : 'Proxy ID 名称需以字母开头，最多 31 个字符。')
          return
        }
        if (proxyNames.has(proxyName.toLowerCase())) {
          setFormError(isEnglish ? `Proxy ID name “${proxyName}” is duplicated.` : `Proxy ID 名称“${proxyName}”重复。`)
          return
        }
        proxyNames.add(proxyName.toLowerCase())
        if (!proxy.local.trim() || !proxy.remote.trim() || !validIpOrSubnet(proxy.local.trim()) || !validIpOrSubnet(proxy.remote.trim())) {
          setFormError(isEnglish ? 'Proxy ID local and remote must be valid IP addresses or subnets.' : 'Proxy ID 的本地和远端必须为有效的 IP 地址或网段。')
          return
        }
        if (!(proxy.protocol === 'any' || proxy.protocol === 'tcp' || proxy.protocol === 'udp' || (/^\d+$/.test(proxy.protocol) && Number(proxy.protocol) >= 1 && Number(proxy.protocol) <= 254))) {
          setFormError(isEnglish ? 'Proxy ID protocol must be any, tcp, udp or a number between 1 and 254.' : 'Proxy ID 协议必须为 any、tcp、udp 或 1–254 的数字。')
          return
        }
      }
    }
    if (editor.choice === 'global-protect-satellite') {
      if (!editor.tunnelInterface.trim()) {
        setFormError(isEnglish ? 'Select a tunnel interface for the GlobalProtect Satellite tunnel.' : '请为 GlobalProtect 卫星隧道选择隧道接口。')
        return
      }
      if (tunnelInterfaces.length > 0 && !tunnelInterfaces.includes(editor.tunnelInterface)) {
        setFormError(isEnglish ? 'Select a tunnel interface that exists on this device.' : '请选择设备上已存在的隧道接口。')
        return
      }
      const portal = editor.satellitePortal.trim()
      if (!portal) {
        setFormError(isEnglish ? 'Enter the GlobalProtect portal address.' : '请填写 GlobalProtect 门户地址。')
        return
      }
      if (portal.length > 255) {
        setFormError(isEnglish ? 'The portal address can be up to 255 characters.' : '门户地址最多 255 个字符。')
        return
      }
      if (!editor.gpLocalInterface.trim()) {
        setFormError(isEnglish ? 'Select the local interface used to reach the portal.' : '请选择用于连接门户的本地接口。')
        return
      }
      if (allInterfaceNames.length > 0 && !allInterfaceNames.includes(editor.gpLocalInterface)) {
        setFormError(isEnglish ? 'Select a local interface that exists on this device.' : '请选择设备上已存在的本地接口。')
        return
      }
      if (!validGpLocalAddress(editor.gpLocalIpv4, 'ipv4')) {
        setFormError(isEnglish ? 'The local IPv4 address must be an IPv4 address with prefix length configured on the selected interface.' : '本地 IPv4 地址必须是所选接口上配置的带前缀 IPv4 地址。')
        return
      }
      if (!validGpLocalAddress(editor.gpLocalIpv6, 'ipv6')) {
        setFormError(isEnglish ? 'The local IPv6 address must be an IPv6 address with prefix length configured on the selected interface.' : '本地 IPv6 地址必须是所选接口上配置的带前缀 IPv6 地址。')
        return
      }
      if (editor.gpPublishRoutes.some((route) => !validRoute(route))) {
        setFormError(isEnglish ? 'Each published route must be a valid IP address or subnet.' : '每条发布路由必须是有效的 IP 地址或子网。')
        return
      }
      if (editor.gpLocalCertificate.trim().length > 255 || editor.gpCertificateProfile.trim().length > 255) {
        setFormError(isEnglish ? 'Certificate and certificate profile names can be up to 255 characters.' : '证书与证书配置文件名称最多 255 个字符。')
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(
        editor.isNew
          ? isEnglish ? `IPSec tunnel “${name}” created (not yet committed).` : `已创建 IPSec 隧道“${name}”（尚未提交）。`
          : isEnglish ? `IPSec tunnel “${name}” saved (not yet committed).` : `已保存 IPSec 隧道“${name}”（尚未提交）。`,
        'success'
      )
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

  const toggleSelected = async (disabled: boolean): Promise<void> => {
    if (offline || !hasSelection) return
    for (const entry of selectedEntries) {
      const name = entry.attributes.name ?? ''
      const updated = cloneElement(entry)
      setBool(updated, 'disabled', disabled)
      await unwrap(window.pa.executeRawApi({ action: 'edit', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`, element: serializeElement(updated) }))
    }
    notify(
      disabled
        ? isEnglish ? `${selectedEntries.length} IPSec tunnel(s) disabled (not yet committed).` : `已禁用 ${selectedEntries.length} 条 IPSec 隧道（尚未提交）。`
        : isEnglish ? `${selectedEntries.length} IPSec tunnel(s) enabled (not yet committed).` : `已启用 ${selectedEntries.length} 条 IPSec 隧道（尚未提交）。`,
      'success'
    )
    setSelectedKeys([])
    reload()
  }
  const enableSelected = async (): Promise<void> => {
    try { await toggleSelected(false) } catch (toggleError) {
      notify(`${isEnglish ? 'Failed to enable IPSec tunnels: ' : '启用 IPSec 隧道失败：'}${messageOf(toggleError)}`, 'error')
    }
  }
  const disableSelected = async (): Promise<void> => {
    try { await toggleSelected(true) } catch (toggleError) {
      notify(`${isEnglish ? 'Failed to disable IPSec tunnels: ' : '禁用 IPSec 隧道失败：'}${messageOf(toggleError)}`, 'error')
    }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || !hasSelection) return
    const ok = await confirm({
      title: isEnglish ? 'Delete IPSec Tunnel' : '删除 IPSec 隧道',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete IPSec tunnel “${selectedEntries[0].attributes.name ?? ''}”?` : `确定删除 IPSec 隧道“${selectedEntries[0].attributes.name ?? ''}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected IPSec tunnels?` : `确定删除选中的 ${selectedEntries.length} 条 IPSec 隧道吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} IPSec tunnel(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 条 IPSec 隧道（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const choiceLabel = (choice: IpsecEditor['choice']): string =>
    choice === 'manual-key'
      ? (isEnglish ? 'Manual Key' : '手动密钥')
      : choice === 'global-protect-satellite'
        ? (isEnglish ? 'GlobalProtect Satellite' : 'GlobalProtect 卫星')
        : (isEnglish ? 'Auto Key' : '自动密钥')

  const exportCsv = (): void => {
    const header = ['Name', 'Status', 'Type', 'IKE Interface', 'IKE Local IP', 'Peer Address', 'Tunnel Interface', 'Virtual Router', 'Virtual System', 'Security Zone', 'Comment']
    const lines = rows.map((row) => {
      const peer = row.data.choice === 'manual-key' ? row.data.manualPeer : row.data.choice === 'global-protect-satellite' ? row.data.satellitePortal : row.ike?.peer ?? ''
      return [row.name, row.data.disabled ? 'Disabled' : 'Enabled', choiceLabel(row.data.choice), row.ike?.iface ?? '', row.ike?.localIp ?? '', peer, row.data.tunnelInterface, '', 'vsys1', '', row.data.comment].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')
    })
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'ipsec-tunnels.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    {
      key: 'name', label: isEnglish ? 'NAME' : '名称', width: 95,
      render: (row: (typeof rows)[number]) => (
        <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row.entry) }}>{row.name}</button>
      )
    },
    {
      key: 'status', label: isEnglish ? 'STATUS' : '状态', width: 95,
      render: (row: (typeof rows)[number]) => (
        <span className="cwui-status"><i className={`cwui-status-dot ${row.data.disabled ? 'is-off' : 'is-ok'}`} />{row.data.disabled ? (isEnglish ? 'Disabled' : '已禁用') : (isEnglish ? 'Enabled' : '已启用')}</span>
      )
    },
    {
      key: 'type', label: isEnglish ? 'TYPE' : '类型', width: 95,
      render: (row: (typeof rows)[number]) => choiceLabel(row.data.choice)
    }
  ]
  const ikeColumns = [
    { key: 'ikeInterface', label: isEnglish ? 'INTERFACE' : '接口', width: 95, render: (row: (typeof rows)[number]) => row.ike?.iface || '—' },
    { key: 'ikeLocalIp', label: isEnglish ? 'LOCAL IP' : '本地 IP', width: 95, render: (row: (typeof rows)[number]) => row.ike?.localIp || '—' },
    { key: 'peer', label: isEnglish ? 'PEER ADDRESS' : '对端地址', width: 95, render: (row: (typeof rows)[number]) => (row.data.choice === 'manual-key' ? row.data.manualPeer : row.data.choice === 'global-protect-satellite' ? row.data.satellitePortal : row.ike?.peer) || '—' },
    { key: 'ikeStatus', label: isEnglish ? 'STATUS' : '状态', width: 95, render: () => '—' }
  ]
  const tunnelColumns = [
    { key: 'tunnelInterface', label: isEnglish ? 'INTERFACE' : '接口', width: 95, render: (row: (typeof rows)[number]) => row.data.tunnelInterface || '—' },
    { key: 'virtualRouter', label: isEnglish ? 'VIRTUAL ROUTER' : '虚拟路由器', width: 95, render: () => '—' },
    { key: 'virtualSystem', label: isEnglish ? 'VIRTUAL SYSTEM' : '虚拟系统', width: 95, render: () => 'vsys1' },
    { key: 'securityZone', label: isEnglish ? 'SECURITY ZONE' : '安全域', width: 95, render: () => '—' },
    { key: 'tunnelStatus', label: isEnglish ? 'STATUS' : '状态', width: 95, render: () => '—' }
  ]
  const groups = [
    { columns },
    { label: isEnglish ? 'IKE Gateway/Satellite' : 'IKE 网关/卫星', columns: ikeColumns },
    { label: isEnglish ? 'Tunnel Interface' : '隧道接口', columns: tunnelColumns },
    { columns: [{ key: 'comment', label: isEnglish ? 'COMMENT' : '备注', width: 95, render: (row: (typeof rows)[number]) => row.data.comment || '' }] }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'enable', label: isEnglish ? 'Enable' : '启用', icon: <Power size={14} />, onClick: () => void enableSelected(), disabled: offline || !hasSelection || allSelectedEnabled },
    { key: 'disable', label: isEnglish ? 'Disable' : '禁用', icon: <Ban size={14} />, onClick: () => void disableSelected(), disabled: offline || !hasSelection || allSelectedDisabled },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  const ikeOptions = useMemo(() => [...new Set([editor?.ikeGateway, ...ikeGateways].filter((value): value is string => Boolean(value)))], [editor?.ikeGateway, ikeGateways])
  const tunnelOptions = useMemo(() => [...new Set([editor?.tunnelInterface, ...tunnelInterfaces].filter((value): value is string => Boolean(value)))], [editor?.tunnelInterface, tunnelInterfaces])
  const cryptoOptions = useMemo(() => [...new Set([editor?.cryptoProfile, ...cryptoProfiles].filter((value): value is string => Boolean(value)))], [editor?.cryptoProfile, cryptoProfiles])
  const monitorOptions = useMemo(() => [...new Set([editor?.monitorProfile, ...monitorProfiles].filter((value): value is string => Boolean(value)))], [editor?.monitorProfile, monitorProfiles])
  const allInterfaceNames = useMemo(() => {
    const values = new Set(Object.keys(interfaceInfo))
    if (editor?.gpLocalInterface) values.add(editor.gpLocalInterface)
    return [...values].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
  }, [editor?.gpLocalInterface, interfaceInfo])
  const gpLocalInfo = editor ? interfaceInfo[editor.gpLocalInterface] : undefined
  const gpIpv4Options = useMemo(() => {
    const values = new Set(gpLocalInfo?.ipv4 ?? [])
    if (editor?.gpLocalIpv4) values.add(editor.gpLocalIpv4)
    return [...values]
  }, [editor?.gpLocalIpv4, gpLocalInfo])
  const gpIpv6Options = useMemo(() => {
    const values = new Set(gpLocalInfo?.ipv6 ?? [])
    if (editor?.gpLocalIpv6) values.add(editor.gpLocalIpv6)
    return [...values]
  }, [editor?.gpLocalIpv6, gpLocalInfo])
  const certificateOptions = useMemo(() => {
    const values = new Set(certificates)
    if (editor?.gpLocalCertificate) values.add(editor.gpLocalCertificate)
    return [...values]
  }, [certificates, editor?.gpLocalCertificate])
  const certificateProfileOptions = useMemo(() => {
    const values = new Set(certificateProfiles)
    if (editor?.gpCertificateProfile) values.add(editor.gpCertificateProfile)
    return [...values]
  }, [certificateProfiles, editor?.gpCertificateProfile])
  const gpPortalIsIp = editor ? isIpLiteral(editor.satellitePortal.trim()) : false
  const proxyRows = useMemo(() => {
    if (!editor) return []
    return editor.proxyIds.map((row, index) => ({ row, index })).filter(({ row }) => row.family === proxyFamily)
  }, [editor, proxyFamily])
  const proxyKeys = proxyRows.map(({ index }) => index)
  const allProxySelected = proxyKeys.length > 0 && proxyKeys.every((key) => proxySelected.includes(key))
  const toggleProxySelection = (index: number, checked: boolean): void => {
    setProxySelected((current) => checked ? [...new Set([...current, index])] : current.filter((item) => item !== index))
  }
  const addProxy = (): void => {
    if (!editor) return
    const name = uniqueProxyName(editor.proxyIds)
    updateEditor({ proxyIds: [...editor.proxyIds, { name, local: '', remote: '', protocol: 'any', family: proxyFamily }] })
    setProxySelected([])
  }
  const deleteProxy = (): void => {
    if (!editor) return
    updateEditor({ proxyIds: editor.proxyIds.filter((_, index) => !proxySelected.includes(index)) })
    setProxySelected([])
  }

  const dialogFooterDisabled = !editor || saving || requiredMissing(editor)
  const proxyIdsTabAllowed = Boolean(editor) && editor?.choice === 'auto-key' && (editor.ipsecMode !== 'transport' || transportProxyIdSupported)
  const activeDialogTab: DialogTab = dialogTab === 'proxyIds' && !proxyIdsTabAllowed ? 'general' : dialogTab
  const generalTab = editor ? (
    <div className="cwui-form">
      <CwFormRow label={isEnglish ? 'Name' : '名称'}>
        <input
          id="cw-ipsec-name"
          className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`}
          value={editor.name}
          disabled={!editor.isNew}
          maxLength={63}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => updateEditor({ name: event.target.value })}
        />
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Tunnel Interface' : '隧道接口'}>
        <select id="cw-ipsec-tunnel" className={`cwui-select ${!editor.tunnelInterface ? 'is-invalid' : ''}`} value={editor.tunnelInterface} onChange={(event) => updateEditor({ tunnelInterface: event.target.value })}>
          <option value="" />
          {tunnelOptions.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Type' : '类型'}>
        <div className="cwui-radio-row">
          {(['auto-key', 'manual-key', 'global-protect-satellite'] as const).map((choice) => (
            <label key={choice} className="cwui-radio" title={isEnglish ? 'The tunnel type cannot be changed here; existing type-specific settings are preserved.' : '隧道类型在此不可更改；已有专有设置会原样保留。'}>
              <input type="radio" name="cw-ipsec-type" checked={editor.choice === choice} readOnly />{choiceLabel(choice)}
            </label>
          ))}
        </div>
      </CwFormRow>
      {editor.choice === 'manual-key' ? (
        <>
          <CwFormRow label={isEnglish ? 'Peer Address' : '对端地址'}>
            <input id="cw-ipsec-mk-peer" className="cwui-input" value={editor.manualPeer} spellCheck={false} placeholder="192.0.2.2" onChange={(event) => updateEditor({ manualPeer: event.target.value })} />
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Local Interface' : '本地接口'}>
            <select id="cw-ipsec-mk-interface" className="cwui-select" value={editor.manualLocalInterface} onChange={(event) => updateEditor({ manualLocalInterface: event.target.value })}>
              <option value="" />
              {allInterfaceNames.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Local Address Type' : '本地地址类型'}>
            <select id="cw-ipsec-mk-addrtype" className="cwui-select" value={editor.manualLocalAddressType} onChange={(event) => updateEditor({ manualLocalAddressType: event.target.value === 'floating-ip' ? 'floating-ip' : 'ip', manualLocalIp: '' })}>
              <option value="ip">{isEnglish ? 'Local IP' : '本地 IP'}</option>
              <option value="floating-ip">{isEnglish ? 'Floating IP' : '浮动 IP'}</option>
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Local Address' : '本地地址'}>
            <input id="cw-ipsec-mk-localip" className="cwui-input" value={editor.manualLocalIp} spellCheck={false} onChange={(event) => updateEditor({ manualLocalIp: event.target.value })} />
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Local SPI' : '本地 SPI'}>
            <input id="cw-ipsec-mk-localspi" className="cwui-input" value={editor.manualLocalSpi} spellCheck={false} placeholder="00001000" onChange={(event) => updateEditor({ manualLocalSpi: event.target.value })} />
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Remote SPI' : '远端 SPI'}>
            <input id="cw-ipsec-mk-remotespi" className="cwui-input" value={editor.manualRemoteSpi} spellCheck={false} placeholder="00001001" onChange={(event) => updateEditor({ manualRemoteSpi: event.target.value })} />
          </CwFormRow>
          <CwFormRow label="">
            <label className="cwui-check"><input id="cw-ipsec-mk-nat" type="checkbox" checked={editor.manualNatTraversal} onChange={(event) => updateEditor({ manualNatTraversal: event.target.checked })} /><span>{isEnglish ? 'NAT Traversal' : 'NAT 穿越'}</span></label>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Protocol' : '协议'}>
            <select id="cw-ipsec-mk-protocol" className="cwui-select" value={editor.manualProtocol} onChange={(event) => {
              const protocol = event.target.value === 'ah' ? 'ah' : 'esp'
              updateEditor({ manualProtocol: protocol, ...(protocol === 'ah' && editor.manualAuthAlgorithm === 'none' ? { manualAuthAlgorithm: 'sha256', manualAuthKey: '', manualAuthKeySet: false } : {}) })
            }}>
              <option value="esp">ESP</option>
              <option value="ah">AH</option>
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Authentication Algorithm' : '认证算法'}>
            <select id="cw-ipsec-mk-authalg" className="cwui-select" value={editor.manualAuthAlgorithm} onChange={(event) => updateEditor({ manualAuthAlgorithm: event.target.value, manualAuthKey: '', manualAuthKeySet: false })}>
              {(editor.manualProtocol === 'ah' ? MANUAL_AH_ALGORITHMS : MANUAL_AUTH_ALGORITHMS).map((algorithm) => <option key={algorithm} value={algorithm}>{algorithm}</option>)}
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Authentication Key' : '认证密钥'}>
            <input id="cw-ipsec-mk-authkey" type="password" className="cwui-input" value={editor.manualAuthKey} spellCheck={false} autoComplete="off" placeholder={editor.manualAuthKeySet ? (isEnglish ? 'Set (encrypted); leave blank to keep' : '已设置（加密）；留空保持不变') : 'xxxxxxxx-xxxxxxxx-...'} onChange={(event) => updateEditor({ manualAuthKey: event.target.value })} />
          </CwFormRow>
          <CwFormRow label="">
            <label className="cwui-check"><input id="cw-ipsec-mk-clear-auth" type="checkbox" checked={editor.manualClearAuthKey} disabled={!editor.manualAuthKeySet} onChange={(event) => updateEditor({ manualClearAuthKey: event.target.checked })} /><span>{isEnglish ? 'Clear Authentication Key' : '清除认证密钥'}</span></label>
          </CwFormRow>
          {editor.manualProtocol === 'esp' ? (
            <>
              <CwFormRow label={isEnglish ? 'Encryption Algorithm' : '加密算法'}>
                <select id="cw-ipsec-mk-encalg" className="cwui-select" value={editor.manualEncryptionAlgorithm} onChange={(event) => updateEditor({ manualEncryptionAlgorithm: event.target.value, manualEncryptionKey: '', manualEncryptionKeySet: false, manualSalt: '' })}>
                  {MANUAL_ENCRYPTION_ALGORITHMS.map((algorithm) => <option key={algorithm} value={algorithm}>{algorithm}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Encryption Key' : '加密密钥'}>
                <input id="cw-ipsec-mk-enckey" type="password" className="cwui-input" value={editor.manualEncryptionKey} spellCheck={false} autoComplete="off" placeholder={editor.manualEncryptionKeySet ? (isEnglish ? 'Set (encrypted); leave blank to keep' : '已设置（加密）；留空保持不变') : 'xxxxxxxx-xxxxxxxx-...'} onChange={(event) => updateEditor({ manualEncryptionKey: event.target.value })} />
              </CwFormRow>
              <CwFormRow label="">
                <label className="cwui-check"><input id="cw-ipsec-mk-clear-enc" type="checkbox" checked={editor.manualClearEncryptionKey} disabled={!editor.manualEncryptionKeySet} onChange={(event) => updateEditor({ manualClearEncryptionKey: event.target.checked })} /><span>{isEnglish ? 'Clear Encryption Key' : '清除加密密钥'}</span></label>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Encryption Salt' : '加密盐值'}>
                <input id="cw-ipsec-mk-salt" className="cwui-input" value={editor.manualSalt} spellCheck={false} onChange={(event) => updateEditor({ manualSalt: event.target.value })} />
              </CwFormRow>
            </>
          ) : null}
        </>
      ) : null}
      {editor.choice === 'global-protect-satellite' ? (
        <>
          <CwFormRow label={isEnglish ? 'Portal Address' : '门户地址'}>
            <input id="cw-ipsec-gp-portal" className={`cwui-input ${!editor.satellitePortal.trim() ? 'is-invalid' : ''}`} value={editor.satellitePortal} spellCheck={false} placeholder="portal.example.com" onChange={(event) => updateEditor({ satellitePortal: event.target.value })} />
          </CwFormRow>
          {!gpPortalIsIp ? (
            <CwFormRow label="">
              <label className="cwui-check"><input type="checkbox" checked={editor.gpIpv6Preferred} onChange={(event) => updateEditor({ gpIpv6Preferred: event.target.checked })} /><span>{isEnglish ? 'Prefer IPv6 for portal registration' : '注册门户时优先使用 IPv6'}</span></label>
            </CwFormRow>
          ) : null}
          <CwFormRow label={isEnglish ? 'Local Interface' : '本地接口'}>
            <select id="cw-ipsec-gp-interface" className={`cwui-select ${!editor.gpLocalInterface ? 'is-invalid' : ''}`} value={editor.gpLocalInterface} onChange={(event) => updateEditor({ gpLocalInterface: event.target.value, gpLocalIpv4: '', gpLocalIpv6: '' })}>
              <option value="" />
              {allInterfaceNames.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'IP Type' : 'IP 类型'}>
            <select id="cw-ipsec-gp-iptype" className="cwui-select" value={editor.gpLocalAddressType} onChange={(event) => updateEditor({ gpLocalAddressType: event.target.value === 'floating-ip' ? 'floating-ip' : 'ip' })}>
              <option value="ip">{isEnglish ? 'Local IP' : '本地 IP'}</option>
              <option value="floating-ip">{isEnglish ? 'Floating IP' : '浮动 IP'}</option>
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'IPv4 Address' : 'IPv4 地址'}>
            <select id="cw-ipsec-gp-ipv4" className="cwui-select" value={editor.gpLocalIpv4} onChange={(event) => updateEditor({ gpLocalIpv4: event.target.value })}>
              <option value="">{isEnglish ? 'None' : '无'}</option>
              {gpIpv4Options.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'IPv6 Address' : 'IPv6 地址'}>
            <select id="cw-ipsec-gp-ipv6" className="cwui-select" value={editor.gpLocalIpv6} onChange={(event) => updateEditor({ gpLocalIpv6: event.target.value })}>
              <option value="">{isEnglish ? 'None' : '无'}</option>
              {gpIpv6Options.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </CwFormRow>
          <fieldset className="cwui-fieldset">
            <legend>{isEnglish ? 'Route Publication and External CA' : '路由发布与外置 CA'}</legend>
            <CwFormRow label="">
              <label className="cwui-check"><input type="checkbox" checked={editor.gpPublishConnectedRoutes} onChange={(event) => updateEditor({ gpPublishConnectedRoutes: event.target.checked })} /><span>{isEnglish ? 'Publish all static and connected routes' : '发布所有静态与直连路由'}</span></label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Published Routes' : '发布路由'}>
              <CwTagInput value={editor.gpPublishRoutes} onChange={(gpPublishRoutes) => updateEditor({ gpPublishRoutes })} isEnglish={isEnglish} placeholder="10.0.0.0/24" />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'External CA Local Certificate' : '外置 CA 本地证书'}>
              <select id="cw-ipsec-gp-cert" className="cwui-select" value={editor.gpLocalCertificate} onChange={(event) => updateEditor({ gpLocalCertificate: event.target.value })}>
                <option value="">{isEnglish ? 'None' : '无'}</option>
                {certificateOptions.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'External CA Certificate Profile' : '外置 CA 证书配置文件'}>
              <select id="cw-ipsec-gp-certprofile" className="cwui-select" value={editor.gpCertificateProfile} onChange={(event) => updateEditor({ gpCertificateProfile: event.target.value })}>
                <option value="">{isEnglish ? 'None' : '无'}</option>
                {certificateProfileOptions.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </CwFormRow>
          </fieldset>
        </>
      ) : null}
      {editor.choice === 'auto-key' ? (
        <>
          <CwFormRow label={isEnglish ? 'Address Type' : '地址类型'}>
            <div className="cwui-radio-row">
              <label className="cwui-radio"><input type="radio" name="cw-ipsec-af" checked={!editor.ipv6} onChange={() => updateEditor({ ipv6: false })} />IPv4</label>
              <label className="cwui-radio"><input type="radio" name="cw-ipsec-af" checked={editor.ipv6} onChange={() => updateEditor({ ipv6: true })} />IPv6</label>
            </div>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'IKE Gateway' : 'IKE 网关'}>
            <select id="cw-ipsec-gateway" className={`cwui-select ${!editor.ikeGateway ? 'is-invalid' : ''}`} value={editor.ikeGateway} onChange={(event) => updateEditor({ ikeGateway: event.target.value })}>
              <option value="" />
              {ikeOptions.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'IPSec Crypto Profile' : 'IPSec 加密配置文件'}>
            <select id="cw-ipsec-crypto" className="cwui-select" value={editor.cryptoProfile} onChange={(event) => updateEditor({ cryptoProfile: event.target.value })}>
              {cryptoOptions.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </CwFormRow>
          <CwFormRow label="">
            <label className="cwui-toggle-row">
              <input type="checkbox" checked={showAdvanced} onChange={(event) => { setShowAdvanced(event.target.checked); setDirty(true) }} />
              <span>{isEnglish ? 'Show Advanced Options' : '显示高级选项'}</span>
            </label>
          </CwFormRow>
          {showAdvanced ? (
            <>
              <CwFormRow label="">
                <div className="cwui-advanced-line">
                  <label className="cwui-check"><input type="checkbox" checked={editor.antiReplay} onChange={(event) => updateEditor({ antiReplay: event.target.checked })} /><span>{isEnglish ? 'Enable Replay Protection' : '启用重放保护'}</span></label>
                  <div className="cwui-inline-field">
                    <span className="cwui-inline-label">{isEnglish ? 'Anti Replay Window' : '反重放窗口'}</span>
                    <select className="cwui-select cwui-inline-select" value={editor.antiReplayWindow} disabled={!editor.antiReplay} onChange={(event) => updateEditor({ antiReplayWindow: event.target.value })}>
                      {WINDOW_OPTIONS.map((value) => <option key={value} value={String(value)}>{value}</option>)}
                    </select>
                  </div>
                </div>
              </CwFormRow>
              <CwFormRow label="">
                <label className="cwui-check"><input type="checkbox" checked={editor.copyTos} onChange={(event) => updateEditor({ copyTos: event.target.checked })} /><span>{isEnglish ? 'Copy ToS Header' : '复制 ToS 头'}</span></label>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'IPSec Mode' : 'IPSec 模式'}>
                <div className="cwui-radio-row">
                  <label className="cwui-radio"><input type="radio" name="cw-ipsec-mode" checked={editor.ipsecMode === 'tunnel'} onChange={() => updateEditor({ ipsecMode: 'tunnel' })} />{isEnglish ? 'Tunnel' : '隧道'}</label>
                  {transportModeSupported || editor.ipsecMode === 'transport' ? (
                    <label className="cwui-radio"><input type="radio" name="cw-ipsec-mode" checked={editor.ipsecMode === 'transport'} disabled={!transportModeSupported} onChange={() => updateEditor({ ipsecMode: 'transport' })} />{isEnglish ? 'Transport' : '传输'}</label>
                  ) : null}
                </div>
              </CwFormRow>
              {editor.ipsecMode === 'transport' && !transportModeSupported ? (
                <CwFormRow label="">
                  <div className="cwui-acl-help">{isEnglish ? 'IPSec transport mode requires PAN-OS 11.0 or later. Existing transport-mode configuration is preserved and is not editable on this release.' : 'IPSec 传输模式需要 PAN-OS 11.0 或更高版本；当前版本会保留已有传输模式配置但不可修改。'}</div>
                </CwFormRow>
              ) : null}
              {editor.ipsecMode === 'transport' && transportModeSupported && !transportProxyIdSupported ? (
                <CwFormRow label="">
                  <div className="cwui-acl-help">{isEnglish ? 'Proxy IDs in transport mode require PAN-OS 11.1.5 or later. Existing proxy IDs are preserved and are not editable on this release.' : '传输模式代理 ID 需要 PAN-OS 11.1.5 或更高版本；当前版本会保留已有代理 ID 但不可修改。'}</div>
                </CwFormRow>
              ) : null}
              <CwFormRow label="">
                <label className="cwui-check"><input type="checkbox" checked={editor.greEncapsulation} onChange={(event) => updateEditor({ greEncapsulation: event.target.checked })} /><span>{isEnglish ? 'Add GRE Encapsulation' : '添加 GRE 封装'}</span></label>
              </CwFormRow>
              <fieldset className="cwui-fieldset">
                <legend>
                  <label className="cwui-check"><input type="checkbox" checked={editor.monitorEnabled} onChange={(event) => updateEditor({ monitorEnabled: event.target.checked })} /><span>{isEnglish ? 'Tunnel Monitor' : '隧道监控'}</span></label>
                </legend>
                <CwFormRow label={isEnglish ? 'Destination IP' : '目标 IP'}>
                  <input className="cwui-input" value={editor.monitorDestination} disabled={!editor.monitorEnabled} spellCheck={false} onChange={(event) => updateEditor({ monitorDestination: event.target.value })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Profile' : '配置文件'}>
                  <select className="cwui-select" value={editor.monitorProfile} disabled={!editor.monitorEnabled} onChange={(event) => updateEditor({ monitorProfile: event.target.value })}>
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    {monitorOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </CwFormRow>
              </fieldset>
            </>
          ) : null}
        </>
      ) : null}
      <CwFormRow label={isEnglish ? 'Comment' : '备注'}>
        <input className="cwui-input" value={editor.comment} maxLength={1023} spellCheck={false} onChange={(event) => updateEditor({ comment: event.target.value })} />
      </CwFormRow>
    </div>
  ) : null

  const proxyTab = editor ? (
    <div className="cwui-proxy-tab">
      <div className="cwui-subtabs" role="tablist">
        <button type="button" role="tab" aria-selected={proxyFamily === 'ipv4'} className={`cwui-subtab ${proxyFamily === 'ipv4' ? 'is-active' : ''}`} onClick={() => { setProxyFamily('ipv4'); setProxySelected([]) }}>IPv4</button>
        <button type="button" role="tab" aria-selected={proxyFamily === 'ipv6'} className={`cwui-subtab ${proxyFamily === 'ipv6' ? 'is-active' : ''}`} onClick={() => { setProxyFamily('ipv6'); setProxySelected([]) }}>IPv6</button>
      </div>
      <div className="cwui-subgrid-wrap">
        <table className="cwui-subgrid cwui-proxy-grid">
          <colgroup>
            <col style={{ width: 30 }} />
            <col style={{ width: 190 }} />
            <col style={{ width: 190 }} />
            <col style={{ width: 190 }} />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th className="cwui-check-head"><input type="checkbox" className="cwui-row-check" checked={allProxySelected} aria-label={isEnglish ? 'Select all proxy IDs' : '选择全部 Proxy ID'} onChange={() => setProxySelected(allProxySelected ? [] : proxyKeys)} /></th>
              <th>{isEnglish ? 'PROXY ID' : 'PROXY ID'}</th>
              <th>{isEnglish ? 'LOCAL' : '本地'}</th>
              <th>{isEnglish ? 'REMOTE' : '远端'}</th>
              <th>{isEnglish ? 'PROTOCOL' : '协议'}</th>
            </tr>
          </thead>
          <tbody>
            {proxyRows.length === 0 ? (
              <tr><td colSpan={5} className="cwui-proxy-empty" /></tr>
            ) : proxyRows.map(({ row, index }) => (
              <tr key={index} className={proxySelected.includes(index) ? 'is-selected' : undefined}>
                <td className="cwui-check-cell"><input type="checkbox" className="cwui-row-check" checked={proxySelected.includes(index)} onChange={(event) => toggleProxySelection(index, event.target.checked)} /></td>
                <td><input className="cwui-input" value={row.name} spellCheck={false} aria-label={isEnglish ? 'Proxy ID name' : 'Proxy ID 名称'} onChange={(event) => updateProxy(index, { name: event.target.value })} /></td>
                <td><input className="cwui-input" value={row.local} spellCheck={false} placeholder="10.0.0.0/24" aria-label={isEnglish ? 'Proxy ID local' : 'Proxy ID 本地'} onChange={(event) => updateProxy(index, { local: event.target.value })} /></td>
                <td><input className="cwui-input" value={row.remote} spellCheck={false} placeholder="10.1.0.0/24" aria-label={isEnglish ? 'Proxy ID remote' : 'Proxy ID 远端'} onChange={(event) => updateProxy(index, { remote: event.target.value })} /></td>
                <td><input className="cwui-input" value={row.protocol} spellCheck={false} aria-label={isEnglish ? 'Proxy ID protocol' : 'Proxy ID 协议'} onChange={(event) => updateProxy(index, { protocol: event.target.value })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <CwActionBar actions={[
        { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: addProxy },
        { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: deleteProxy, disabled: proxySelected.length === 0 }
      ]} />
    </div>
  ) : null

  return (
    <div className="cwui-page cwui-ipsec-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：IPSec 隧道编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load IPSec tunnels: ' : 'IPSec 隧道读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid
        groups={groups}
        rows={rows}
        rowKey={(row) => row.name}
        selectedKeys={selectedKeys}
        onSelectKeys={setSelectedKeys}
        loading={loading}
        isEnglish={isEnglish}
      />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'IPSec Tunnel' : 'IPSec 隧道'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={dialogFooterDisabled}
          width={800}
        >
          <div className="cwui-dialog-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={activeDialogTab === 'general'} className={`cwui-dialog-tab ${activeDialogTab === 'general' ? 'is-active' : ''}`} onClick={() => setDialogTab('general')}>{isEnglish ? 'General' : '常规'}</button>
            {proxyIdsTabAllowed ? (
              <button type="button" role="tab" aria-selected={activeDialogTab === 'proxyIds'} className={`cwui-dialog-tab ${activeDialogTab === 'proxyIds' ? 'is-active' : ''}`} onClick={() => setDialogTab('proxyIds')}>{isEnglish ? 'Proxy IDs' : '代理 ID'}</button>
            ) : null}
          </div>
          {activeDialogTab === 'general' ? generalTab : proxyTab}
          {formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
    </div>
  )
}
