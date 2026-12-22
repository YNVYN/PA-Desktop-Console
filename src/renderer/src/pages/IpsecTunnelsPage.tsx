import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  LockKeyhole,
  Pencil,
  Plus,
  Power,
  PowerOff,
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
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './IpsecTunnelsPage.css'

const DEVICE_NAME = 'localhost.localdomain'
type IpsecMode = 'tunnel' | 'transport'
const WINDOW_OPTIONS = [64, 128, 256, 512, 1024, 2048, 4096]

export interface IpsecProxyId {
  name: string
  local: string
  remote: string
  protocol: string
  family: 'ipv4' | 'ipv6'
}

export interface IpsecEditor {
  isNew: boolean
  originalName: string
  name: string
  disabled: boolean
  comment: string
  ipsecMode: IpsecMode
  ipv6: boolean
  proxyIds: IpsecProxyId[]
  tunnelInterface: string
  ikeGateway: string
  cryptoProfile: string
  antiReplay: boolean
  antiReplayWindow: string
  copyTos: boolean
  greEncapsulation: boolean
  monitorEnabled: boolean
  monitorDestination: string
  monitorProfile: string
  entry: XmlElement | null
}

const MODE_OPTIONS: Array<{ id: IpsecMode; label: string; labelEn: string; hint: string; hintEn: string }> = [
  { id: 'tunnel', label: '隧道模式（Tunnel）', labelEn: 'Tunnel', hint: '最常用；封装整个 IP 报文，用于站点到站点 VPN。', hintEn: 'Most common; encapsulates the entire IP packet for site-to-site VPN.' },
  { id: 'transport', label: '传输模式（Transport）', labelEn: 'Transport', hint: '仅保护上层载荷，通常用于主机到主机通信。', hintEn: 'Protects the payload only, typically host-to-host.' }
]

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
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

function setBool(parent: XmlElement, tag: string, value: boolean): void {
  setText(parent, tag, value ? 'yes' : 'no')
}

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function readBool(parent: XmlElement | null | undefined, tag: string, fallback = false): boolean {
  const value = readText(parent, tag)
  if (value === 'yes') return true
  if (value === 'no') return false
  return fallback
}

function readProxyProtocol(entry: XmlElement): string {
  const protocol = childOf(entry, 'protocol')
  if (!protocol) return 'any'
  for (const tag of ['any', 'tcp', 'udp']) {
    if (childOf(protocol, tag)) return tag
  }
  return childOf(protocol, 'number')?.text?.trim() || 'any'
}

function readProxyIds(autoKey: XmlElement | null): IpsecProxyId[] {
  const result: IpsecProxyId[] = []
  for (const family of ['ipv4', 'ipv6'] as const) {
    const arr = autoKey ? childOf(autoKey, family === 'ipv4' ? 'proxy-id' : 'proxy-id-v6') : null
    for (const entry of arr?.children ?? []) {
      if (entry.tag !== 'entry') continue
      result.push({
        name: entry.attributes.name ?? '',
        local: readText(entry, 'local'),
        remote: readText(entry, 'remote'),
        protocol: readProxyProtocol(entry),
        family
      })
    }
  }
  return result
}

function buildProxyNode(proxy: IpsecProxyId): XmlElement {
  const entry = emptyElement('entry', { name: proxy.name.trim() })
  setText(entry, 'local', proxy.local.trim())
  setText(entry, 'remote', proxy.remote.trim())
  const protocol = emptyElement('protocol')
  if (proxy.protocol === 'any' || proxy.protocol === 'tcp' || proxy.protocol === 'udp') {
    protocol.children.push(emptyElement(proxy.protocol))
  } else if (/^\d+$/.test(proxy.protocol)) {
    const number = emptyElement('number')
    number.text = proxy.protocol
    protocol.children.push(number)
  } else {
    protocol.children.push(emptyElement('any'))
  }
  entry.children.push(protocol)
  return entry
}

function entryNames(node: XmlElement | null): string[] {
  return (node?.children ?? [])
    .filter((child) => child.tag === 'entry' && child.attributes.name)
    .map((child) => child.attributes.name)
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
}

export function readEditor(entry: XmlElement): Omit<IpsecEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  const autoKey = childOf(entry, 'auto-key')
  const gatewayNode = autoKey ? childOf(autoKey, 'ike-gateway') : null
  const gatewayEntry = gatewayNode ? gatewayNode.children.find((child) => child.tag === 'entry' && child.attributes.name) : null
  const monitor = childOf(entry, 'tunnel-monitor')
  return {
    disabled: readBool(entry, 'disabled'),
    comment: readText(entry, 'comment'),
    ipsecMode: readText(entry, 'ipsec-mode') === 'transport' ? 'transport' : 'tunnel',
    ipv6: readBool(entry, 'ipv6'),
    proxyIds: readProxyIds(autoKey),
    tunnelInterface: readText(entry, 'tunnel-interface'),
    ikeGateway: gatewayEntry?.attributes.name ?? '',
    cryptoProfile: (autoKey ? readText(autoKey, 'ipsec-crypto-profile') : '') || 'default',
    antiReplay: readBool(entry, 'anti-replay', true),
    antiReplayWindow: readText(entry, 'anti-replay-window') || '1024',
    copyTos: readBool(entry, 'copy-tos'),
    greEncapsulation: readBool(entry, 'enable-gre-encapsulation'),
    monitorEnabled: monitor ? readBool(monitor, 'enable', true) : false,
    monitorDestination: readText(monitor, 'destination-ip'),
    monitorProfile: readText(monitor, 'tunnel-monitor-profile')
  }
}

export function defaultEditor(): Omit<IpsecEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  return {
    disabled: false,
    comment: '',
    ipsecMode: 'tunnel',
    ipv6: false,
    proxyIds: [],
    tunnelInterface: '',
    ikeGateway: '',
    cryptoProfile: 'default',
    antiReplay: true,
    antiReplayWindow: '1024',
    copyTos: false,
    greEncapsulation: false,
    monitorEnabled: false,
    monitorDestination: '',
    monitorProfile: ''
  }
}

export function applyEditor(editor: IpsecEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setText(entry, 'ipsec-mode', editor.ipsecMode)
  setBool(entry, 'ipv6', editor.ipv6)
  setBool(entry, 'disabled', editor.disabled)
  setText(entry, 'comment', editor.comment.trim())
  setText(entry, 'tunnel-interface', editor.tunnelInterface)
  removeChildren(entry, 'auto-key')
  const autoKey = emptyElement('auto-key')
  const gateway = emptyElement('ike-gateway')
  gateway.children.push(emptyElement('entry', { name: editor.ikeGateway }))
  autoKey.children.push(gateway)
  setText(autoKey, 'ipsec-crypto-profile', editor.cryptoProfile)
  for (const family of ['ipv4', 'ipv6'] as const) {
    const proxies = editor.proxyIds.filter((proxy) => proxy.family === family && proxy.name.trim())
    if (proxies.length === 0) continue
    const node = emptyElement(family === 'ipv4' ? 'proxy-id' : 'proxy-id-v6')
    node.children = proxies.map((proxy) => buildProxyNode({ ...proxy, family }))
    autoKey.children.push(node)
  }
  entry.children.push(autoKey)
  setBool(entry, 'anti-replay', editor.antiReplay)
  setText(entry, 'anti-replay-window', editor.antiReplayWindow)
  setBool(entry, 'copy-tos', editor.copyTos)
  setBool(entry, 'enable-gre-encapsulation', editor.greEncapsulation)
  removeChildren(entry, 'tunnel-monitor')
  if (editor.monitorEnabled) {
    const monitor = emptyElement('tunnel-monitor')
    setBool(monitor, 'enable', true)
    setText(monitor, 'destination-ip', editor.monitorDestination.trim())
    setText(monitor, 'tunnel-monitor-profile', editor.monitorProfile)
    entry.children.push(monitor)
  }
  return entry
}

export function validIp(value: string): boolean {
  const v4 = value.split('.')
  return (v4.length === 4 && v4.every((part) => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255)) || (/^[0-9a-fA-F:]+$/.test(value) && value.includes(':'))
}

export function IpsecTunnelsPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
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
  const [tunnelInterfaces, setTunnelInterfaces] = useState<string[]>([])
  const [ikeGateways, setIkeGateways] = useState<string[]>([])
  const [cryptoProfiles, setCryptoProfiles] = useState<string[]>(['default'])
  const [monitorProfiles, setMonitorProfiles] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<IpsecEditor | null>(null)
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
        const [result, tunnelIfResult, ikeResult, cryptoResult, monitorResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/interface/tunnel/units` })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/ike/gateway` })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/ike/crypto-profiles/ipsec-crypto-profiles` })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/profiles/monitor-profile` })).catch(missingAsEmpty)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
        const ifSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }, { key: 'tunnel' }, { key: 'units' }
        ]
        const ikeSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'ike' }, { key: 'gateway' }
        ]
        const cryptoSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'ike' }, { key: 'crypto-profiles' }, { key: 'ipsec-crypto-profiles' }
        ]
        const monitorSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'profiles' }, { key: 'monitor-profile' }
        ]
        setTunnelInterfaces(entryNames(parseConfigResponse(tunnelIfResult.raw, ifSteps)))
        setIkeGateways(entryNames(parseConfigResponse(ikeResult.raw, ikeSteps)))
        const cryptoNames = entryNames(parseConfigResponse(cryptoResult.raw, cryptoSteps))
        setCryptoProfiles([...new Set(['default', ...cryptoNames])])
        setMonitorProfiles(entryNames(parseConfigResponse(monitorResult.raw, monitorSteps)))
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

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const data = readEditor(entry)
      return [entry.attributes.name ?? '', data.tunnelInterface, data.ikeGateway, data.cryptoProfile, data.monitorDestination].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const tunnelOptions = useMemo(() => {
    const values = new Set(tunnelInterfaces)
    if (editor?.tunnelInterface) values.add(editor.tunnelInterface)
    return [...values]
  }, [editor, tunnelInterfaces])

  const gatewayOptions = useMemo(() => {
    const values = new Set(ikeGateways)
    if (editor?.ikeGateway) values.add(editor.ikeGateway)
    return [...values]
  }, [editor, ikeGateways])

  const monitorOptions = useMemo(() => {
    const values = new Set(monitorProfiles)
    if (editor?.monitorProfile) values.add(editor.monitorProfile)
    return [...values]
  }, [editor, monitorProfiles])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultEditor(), entry: null })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, ...readEditor(entry), entry: cloneElement(entry) })
    setDirty(false)
    setFormError('')
  }

  const copyEntry = (entry: XmlElement): void => {
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 63)
    setEditor({ isNew: true, originalName: '', name, ...readEditor(entry), entry: null })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<IpsecEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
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
    if (!editor.tunnelInterface) {
      setFormError(isEnglish ? 'Select a tunnel interface (create one under Network > Interfaces > Tunnel if needed).' : '请选择隧道接口（如无可用项，请先到 网络 > 接口 创建 Tunnel 接口）。')
      return
    }
    if (tunnelInterfaces.length > 0 && !tunnelInterfaces.includes(editor.tunnelInterface)) {
      setFormError(isEnglish ? 'Select a tunnel interface that exists on this device.' : '请选择设备上已存在的隧道接口。')
      return
    }
    if (!editor.ikeGateway) {
      setFormError(isEnglish ? 'Select an IKE gateway (create one under Network > Network Profiles > IKE Gateways if needed).' : '请选择 IKE 网关（如无可用项，请先到 网络 > 网络配置文件 > IKE 网关 创建）。')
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
    if (!WINDOW_OPTIONS.includes(Number(editor.antiReplayWindow))) {
      setFormError(isEnglish ? 'Select a valid anti-replay window.' : '请选择有效的反重放窗口大小。')
      return
    }
    if (editor.monitorEnabled) {
      if (!validIp(editor.monitorDestination.trim())) {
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
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `IPSec tunnel “${name}” created (not yet committed).` : `已创建 IPSec 隧道“${name}”（尚未提交）。`
          : isEnglish ? `IPSec tunnel “${name}” saved (not yet committed).` : `已保存 IPSec 隧道“${name}”（尚未提交）。`,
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

  const toggleDisabled = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const nextDisabled = !readEditor(entry).disabled
    const updated = cloneElement(entry)
    setBool(updated, 'disabled', nextDisabled)
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'edit',
          xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`,
          element: serializeElement(updated)
        })
      )
      notify(
        nextDisabled
          ? isEnglish ? `IPSec tunnel “${name}” disabled (not yet committed).` : `已禁用 IPSec 隧道“${name}”（尚未提交）。`
          : isEnglish ? `IPSec tunnel “${name}” enabled (not yet committed).` : `已启用 IPSec 隧道“${name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Failed to toggle IPSec tunnel state: ' : '切换 IPSec 隧道状态失败：'}${messageOf(toggleError)}`, 'error')
    }
  }

  const removeEntry = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete IPSec Tunnel' : '删除 IPSec 隧道',
      message: isEnglish ? `Delete IPSec tunnel “${name}”?` : `确定删除 IPSec 隧道“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Security policies or route-based VPN settings referencing the tunnel interface may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用隧道接口的基于路由的 VPN 设置或策略可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete Tunnel' : '删除隧道',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(isEnglish ? `IPSec tunnel “${name}” deleted (not yet committed).` : `已删除 IPSec 隧道“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const modeLabel = (entry: XmlElement): string => {
    const data = readEditor(entry)
    return data.ipsecMode === 'transport'
      ? (isEnglish ? 'Transport' : '传输模式')
      : (isEnglish ? 'Tunnel' : '隧道模式')
  }

  return (
    <div className="page ipsec-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > IPSec Tunnels' : '网络 > IPSec 隧道'}
        title={isEnglish ? 'IPSec Tunnels' : 'IPSec 隧道'}
        description={isEnglish ? 'Configure IPSec tunnels with tunnel interface, IKE gateway, crypto profile, anti-replay/GRE options and tunnel monitoring.' : '配置 IPSec 隧道：隧道接口、IKE 网关、IPSec 加密配置文件、反重放/GRE 选项与隧道监控。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：IPSec 隧道编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load IPSec tunnels: ' : 'IPSec 隧道读取失败：'}
          {error}
          <button type="button" className="text-link ipsec-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel ipsec-panel">
        <div className="panel-toolbar ipsec-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search tunnels, gateways or tunnel interfaces...' : '搜索隧道、网关或隧道接口...'}
          />
          <div className="toolbar-meta ipsec-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} tunnel(s)` : `共 ${filteredEntries.length} 条隧道`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add IPSec Tunnel' : '新建 IPSec 隧道'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<LockKeyhole size={26} />}
            title={query ? (isEnglish ? 'No matching tunnels' : '没有匹配的隧道') : (isEnglish ? 'No IPSec tunnels yet' : '还没有 IPSec 隧道')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a tunnel by choosing a tunnel interface, an IKE gateway and an IPSec crypto profile; monitoring can be enabled with a destination IP.'
                  : '新建隧道时直接选择隧道接口、IKE 网关与 IPSec 加密配置文件，并可配置监控目标与监控配置文件。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add IPSec Tunnel' : '新建 IPSec 隧道'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table ipsec-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Tunnel Name' : '隧道名称'}</th>
                  <th>{isEnglish ? 'Tunnel Interface' : '隧道接口'}</th>
                  <th>{isEnglish ? 'IKE Gateway / Crypto' : 'IKE 网关 / 加密'}</th>
                  <th>{isEnglish ? 'Monitoring' : '监控'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const data = readEditor(entry)
                  return (
                    <tr key={name} className={data.disabled ? 'row-disabled' : ''}>
                      <td>
                        <div className="ipsec-name">
                          <span className="ipsec-icon"><LockKeyhole size={16} /></span>
                          <div>
                            <strong>{name}</strong>
                            <span>{modeLabel(entry)}{data.disabled ? (isEnglish ? ' · Disabled' : ' · 已禁用') : ''}</span>
                          </div>
                        </div>
                      </td>
                      <td>{data.tunnelInterface ? <code className="ipsec-code">{data.tunnelInterface}</code> : <span className="muted">—</span>}</td>
                      <td>
                        <div className="ipsec-gw">
                          <span>{data.ikeGateway || '—'}</span>
                          <small>{data.cryptoProfile}</small>
                        </div>
                      </td>
                      <td>
                        {data.monitorEnabled ? (
                          <div className="ipsec-monitor">
                            <Badge tone="green">{isEnglish ? 'Enabled' : '已启用'}</Badge>
                            <span>{data.monitorDestination} · {data.monitorProfile}</span>
                          </div>
                        ) : <span className="muted">{isEnglish ? 'Off' : '未启用'}</span>}
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyEntry(entry)} disabled={offline || loading}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label={data.disabled ? (isEnglish ? `Enable ${name}` : `启用 ${name}`) : (isEnglish ? `Disable ${name}` : `禁用 ${name}`)}
                            onClick={() => void toggleDisabled(entry)}
                            disabled={offline || loading}
                          >
                            {data.disabled ? <Power size={15} /> : <PowerOff size={15} />}
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeEntry(entry)} disabled={offline || loading}>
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
              ? isEnglish ? 'Add IPSec Tunnel' : '新建 IPSec 隧道'
              : isEnglish ? `Edit “${editor.name}”` : `编辑 IPSec 隧道“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={840}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="ipsec-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save IPSec Tunnel' : '保存 IPSec 隧道'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="ipsec-editor">
            <section className="ipsec-section">
              <div className="ipsec-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <div className="ipsec-basic-grid">
                <Field
                  label={isEnglish ? 'Tunnel Name' : '隧道名称'}
                  required
                  hint={isEnglish ? 'Start with a letter; up to 63 letters, numbers, ".", "_" and "-" are allowed, for example IPSEC-HQ-BRANCH.' : '需以字母开头，最多 63 个字符，仅支持字母、数字、点、下划线和短横线，例如 IPSEC-HQ-BRANCH。'}
                >
                  <TextInput
                    value={editor.name}
                    autoFocus={editor.isNew}
                    disabled={!editor.isNew}
                    spellCheck={false}
                    autoComplete="off"
                    maxLength={63}
                    placeholder={isEnglish ? 'for example IPSEC-HQ-BRANCH' : '例如 IPSEC-HQ-BRANCH'}
                    onChange={(event) => updateEditor({ name: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Comment (optional)' : '备注（可选）'} hint={isEnglish ? 'Describes the purpose of this tunnel.' : '用于说明该隧道的用途，可选。'}>
                  <TextInput value={editor.comment} maxLength={255} placeholder={isEnglish ? 'Optional comment' : '可选备注'} onChange={(event) => updateEditor({ comment: event.target.value })} />
                </Field>
              </div>
              <div className="ipsec-mode-grid" role="radiogroup" aria-label={isEnglish ? 'IPSec mode' : 'IPSec 模式'}>
                {MODE_OPTIONS.map((option) => (
                  <button key={option.id} type="button" role="radio" aria-checked={editor.ipsecMode === option.id} className={`ipsec-mode-card ${editor.ipsecMode === option.id ? 'is-selected' : ''}`} onClick={() => updateEditor({ ipsecMode: option.id })}>
                    <span className="ipsec-radio" aria-hidden="true" />
                    <span><strong>{isEnglish ? option.labelEn : option.label}</strong><small>{isEnglish ? option.hintEn : option.hint}</small></span>
                  </button>
                ))}
              </div>
            </section>

            <section className="ipsec-section">
              <div className="ipsec-section-head">
                <div>
                  <h3>{isEnglish ? 'Endpoints' : '端点与加密'}</h3>
                  <p>{isEnglish ? 'Choose an existing tunnel interface, IKE gateway and IPSec crypto profile; missing resources can be created from their own pages.' : '选择已有隧道接口、IKE 网关与 IPSec 加密配置文件；若列表为空，请先到对应页面创建。'}</p>
                </div>
              </div>
              <div className="ipsec-endpoint-grid">
                <Field label={isEnglish ? 'Tunnel Interface' : '隧道接口'} required hint={isEnglish ? `${tunnelInterfaces.length} tunnel interface(s) available.` : `共 ${tunnelInterfaces.length} 个隧道接口可用。`}>
                  <SelectInput value={editor.tunnelInterface} aria-label={isEnglish ? 'Tunnel interface' : '隧道接口'} onChange={(event) => updateEditor({ tunnelInterface: event.target.value })}>
                    <option value="">{isEnglish ? 'Select a tunnel interface...' : '请选择隧道接口...'}</option>
                    {tunnelOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'IKE Gateway' : 'IKE 网关'} required hint={isEnglish ? `${ikeGateways.length} gateway(s) available.` : `共 ${ikeGateways.length} 个网关可用。`}>
                  <SelectInput value={editor.ikeGateway} aria-label={isEnglish ? 'IKE gateway' : 'IKE 网关'} onChange={(event) => updateEditor({ ikeGateway: event.target.value })}>
                    <option value="">{isEnglish ? 'Select an IKE gateway...' : '请选择 IKE 网关...'}</option>
                    {gatewayOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'IPSec Crypto Profile' : 'IPSec 加密配置文件'} required hint={isEnglish ? 'Profiles come from Network > Network Profiles > IPSec Crypto.' : '候选项来自 网络 > 网络配置文件 > IPSec 加密。'}>
                  <SelectInput value={editor.cryptoProfile} aria-label={isEnglish ? 'IPSec crypto profile' : 'IPSec 加密配置文件'} onChange={(event) => updateEditor({ cryptoProfile: event.target.value })}>
                    {[...new Set([editor.cryptoProfile, ...cryptoProfiles].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
              </div>
            </section>

            <section className="ipsec-section">
              <div className="ipsec-section-head"><h3>{isEnglish ? 'Tunnel Options' : '隧道选项'}</h3></div>
              <div className="ipsec-option-row">
                <Checkbox checked={editor.antiReplay} label={isEnglish ? 'Enable Anti-Replay' : '启用反重放检查'} onChange={(event) => updateEditor({ antiReplay: event.target.checked })} />
                <div className="ipsec-window">
                  <Field label={isEnglish ? 'Anti-Replay Window' : '反重放窗口'}>
                    <SelectInput value={editor.antiReplayWindow} disabled={!editor.antiReplay} aria-label={isEnglish ? 'Anti-replay window' : '反重放窗口'} onChange={(event) => updateEditor({ antiReplayWindow: event.target.value })}>
                      {WINDOW_OPTIONS.map((size) => <option key={size} value={String(size)}>{size}</option>)}
                    </SelectInput>
                  </Field>
                </div>
                <Checkbox checked={editor.copyTos} label={isEnglish ? 'Copy TOS Bits' : '复制 TOS 位'} onChange={(event) => updateEditor({ copyTos: event.target.checked })} />
                <Checkbox checked={editor.greEncapsulation} label={isEnglish ? 'Allow GRE Encapsulation' : '允许 GRE 封装'} onChange={(event) => updateEditor({ greEncapsulation: event.target.checked })} />
              </div>
            </section>

            <section className="ipsec-section">
              <div className="ipsec-section-head">
                <div>
                  <h3>{isEnglish ? 'Tunnel Monitoring' : '隧道监控'}</h3>
                  <p>{isEnglish ? 'Optionally send ICMP probes to a destination IP and apply a monitor profile action when the tunnel fails.' : '可选择向目标 IP 发送 ICMP 探测，并在隧道故障时按监控配置文件执行动作。'}</p>
                </div>
              </div>
              <Checkbox checked={editor.monitorEnabled} label={isEnglish ? 'Enable Tunnel Monitoring' : '启用隧道监控'} onChange={(event) => updateEditor({ monitorEnabled: event.target.checked })} />
              {editor.monitorEnabled ? (
                <div className="ipsec-monitor-grid">
                  <Field label={isEnglish ? 'Monitor Destination IP' : '监控目标 IP'} required hint={isEnglish ? 'Destination IP used for ICMP probes through the tunnel.' : '通过隧道发送 ICMP 探测的目标 IP。'}>
                    <TextInput value={editor.monitorDestination} spellCheck={false} autoComplete="off" placeholder="10.99.0.2" aria-label={isEnglish ? 'Monitor destination IP' : '监控目标 IP'} onChange={(event) => updateEditor({ monitorDestination: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Monitor Profile' : '监控配置文件'} required hint={isEnglish ? `Choose from existing monitor profiles (${monitorProfiles.length} available).` : `从已有监控配置文件中选择（共 ${monitorProfiles.length} 个可用）。`}>
                    <SelectInput value={editor.monitorProfile} aria-label={isEnglish ? 'Monitor profile' : '监控配置文件'} onChange={(event) => updateEditor({ monitorProfile: event.target.value })}>
                      <option value="">{isEnglish ? 'Select a monitor profile...' : '请选择监控配置文件...'}</option>
                      {monitorOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                    </SelectInput>
                  </Field>
                </div>
              ) : null}
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="ipsec-editor-note">
              {isEnglish ? 'Tunnel interfaces, IKE gateways, crypto profiles and monitor profiles are read from the candidate configuration; proxy-id and other advanced fields on existing tunnels are preserved.' : '隧道接口、IKE 网关、加密配置文件与监控配置文件均从候选配置读取；编辑已有隧道时，proxy-id 等高级字段会原样保留。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
