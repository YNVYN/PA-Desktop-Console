import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Globe,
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
import {
  GpClientAuthEditor,
  GpTunnelConfigEditor,
  GP_OS_OPTIONS,
  applyGpLocalAddress,
  buildGpClientAuthNode,
  buildGpTunnelConfigsNode,
  collectGpInterfaceNames,
  collectTunnelNames,
  gpChild,
  gpEntryNames,
  gpReadBool,
  gpReadText,
  gpRemoveChildren,
  gpSetBool,
  gpSetText,
  readGpClientAuthRows,
  readGpLocalAddress,
  readGpTunnelConfigRows,
  type GpClientAuthRow,
  type GpTunnelConfigRow
} from './gpShared'
import './GlobalProtectGatewaysPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const IP_FAMILIES = [
  { value: 'ipv4', label: 'IPv4 Only', labelZh: '仅 IPv4' },
  { value: 'ipv6', label: 'IPv6 Only', labelZh: '仅 IPv6' },
  { value: 'ipv4_ipv6', label: 'IPv4 and IPv6', labelZh: 'IPv4 与 IPv6' }
]

export interface GatewayEditor {
  isNew: boolean
  originalName: string
  name: string
  localInterface: string
  ipFamily: string
  localIp: string
  sslProfile: string
  certProfile: string
  remoteUserTunnel: string
  logSuccess: boolean
  logFail: boolean
  logSetting: string
  blockQuarantined: boolean
  clientAuthRows: GpClientAuthRow[]
  tunnelConfigRows: GpTunnelConfigRow[]
  entry: XmlElement | null
}

export function readEditor(entry: XmlElement): Omit<GatewayEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  const local = readGpLocalAddress(entry)
  return {
    localInterface: local.localInterface,
    ipFamily: local.ipFamily,
    localIp: local.localIp,
    sslProfile: gpReadText(entry, 'ssl-tls-service-profile'),
    certProfile: gpReadText(entry, 'certificate-profile'),
    remoteUserTunnel: gpReadText(entry, 'remote-user-tunnel'),
    logSuccess: gpReadBool(entry, 'log-success'),
    logFail: gpReadBool(entry, 'log-fail', true),
    logSetting: gpReadText(entry, 'log-setting'),
    blockQuarantined: gpReadBool(entry, 'block-quarantined-devices'),
    clientAuthRows: readGpClientAuthRows(entry),
    tunnelConfigRows: readGpTunnelConfigRows(entry)
  }
}

export function defaultEditor(): Omit<GatewayEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  return {
    localInterface: '',
    ipFamily: 'ipv4',
    localIp: '',
    sslProfile: '',
    certProfile: '',
    remoteUserTunnel: '',
    logSuccess: false,
    logFail: true,
    logSetting: '',
    blockQuarantined: false,
    clientAuthRows: [],
    tunnelConfigRows: []
  }
}

export function applyEditor(editor: GatewayEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  const existing = editor.isNew ? null : editor.entry
  applyGpLocalAddress(entry, existing, {
    localInterface: editor.localInterface.trim(),
    ipFamily: editor.ipFamily,
    localIp: editor.localIp.trim()
  })
  gpSetText(entry, 'ssl-tls-service-profile', editor.sslProfile.trim())
  gpSetText(entry, 'certificate-profile', editor.certProfile.trim())
  gpSetText(entry, 'remote-user-tunnel', editor.remoteUserTunnel.trim())
  gpSetBool(entry, 'log-success', editor.logSuccess)
  gpSetBool(entry, 'log-fail', editor.logFail)
  gpSetText(entry, 'log-setting', editor.logSetting.trim())
  gpSetBool(entry, 'block-quarantined-devices', editor.blockQuarantined)

  const existingAuth = existing ? gpChild(existing, 'client-auth') : null
  gpRemoveChildren(entry, 'client-auth')
  if (editor.clientAuthRows.length > 0) {
    entry.children.push(buildGpClientAuthNode(editor.clientAuthRows, existingAuth, false))
  }
  const existingRutc = existing ? gpChild(existing, 'remote-user-tunnel-configs') : null
  gpRemoveChildren(entry, 'remote-user-tunnel-configs')
  if (editor.tunnelConfigRows.length > 0) {
    entry.children.push(buildGpTunnelConfigsNode(editor.tunnelConfigRows, existingRutc))
  }
  return entry
}

export function validLocalIp(value: string): boolean {
  if (!value) return true
  const [address, mask, extra] = value.split('/')
  if (extra !== undefined || !address || !/^\d{1,3}$/.test(mask ?? '')) return false
  const prefix = Number(mask)
  if (address.includes(':')) return /^[0-9a-fA-F:]+$/.test(address) && prefix >= 0 && prefix <= 128
  const parts = address.split('.')
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255) && prefix >= 0 && prefix <= 32
}

export function validPoolValue(value: string): boolean {
  if (/^\d{1,3}(\.\d{1,3}){3}(\/\d{1,2})?$/.test(value)) return true
  if (/^\d{1,3}(\.\d{1,3}){3}-\d{1,3}(\.\d{1,3}){3}$/.test(value)) return true
  if (/^[0-9a-fA-F:]+\/\d{1,3}$/.test(value) && value.includes(':')) return true
  return false
}

export function validDnsValue(value: string): boolean {
  if (/^[0-9a-fA-F:]+$/.test(value) && value.includes(':')) return true
  const parts = value.split('.')
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

export function validName(value: string): boolean {
  return /^[A-Za-z][A-Za-z0-9._-]*$/.test(value) && value.length <= 31
}

export function GlobalProtectGatewaysPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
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
    [vsysName]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/global-protect/global-protect-gateway`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<string[]>([])
  const [tunnels, setTunnels] = useState<string[]>([])
  const [bindings, setBindings] = useState<XmlElement[]>([])
  const [sslProfiles, setSslProfiles] = useState<string[]>([])
  const [authProfiles, setAuthProfiles] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<GatewayEditor | null>(null)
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
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']`
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const [result, ifaceResult, tunnelResult, bindingResult, sslResult, authResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/interface` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/interface/tunnel/units` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/tunnel/global-protect-gateway` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/ssl-tls-service-profile' })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/authentication-profile' })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const ifaceSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }
        ]
        const tunnelSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }, { key: 'tunnel' }, { key: 'units' }
        ]
        setInterfaces(collectGpInterfaceNames(parseConfigResponse(ifaceResult.raw, ifaceSteps)))
        setTunnels(collectTunnelNames(parseConfigResponse(tunnelResult.raw, tunnelSteps)))
        const bindingSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'tunnel' }, { key: 'global-protect-gateway' }
        ]
        setBindings((parseConfigResponse(bindingResult.raw, bindingSteps)?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        setSslProfiles(gpEntryNames(parseConfigResponse(sslResult.raw, [{ key: 'shared' }, { key: 'ssl-tls-service-profile' }])))
        setAuthProfiles(gpEntryNames(parseConfigResponse(authResult.raw, [{ key: 'shared' }, { key: 'authentication-profile' }])))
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
    const sorted = [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const data = readEditor(entry)
      return [
        entry.attributes.name ?? '',
        data.localInterface,
        data.remoteUserTunnel,
        data.sslProfile,
        ...data.clientAuthRows.map((row) => `${row.name} ${row.authProfile}`),
        ...data.tunnelConfigRows.map((row) => `${row.name} ${row.ipPool} ${row.dnsServer}`)
      ].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const interfaceOptions = useMemo(() => {
    const values = new Set(interfaces)
    if (editor?.localInterface) values.add(editor.localInterface)
    return [...values]
  }, [editor, interfaces])
  const sslOptions = useMemo(() => {
    const values = new Set(sslProfiles)
    if (editor?.sslProfile) values.add(editor.sslProfile)
    return [...values]
  }, [editor, sslProfiles])
  const tunnelOptions = useMemo(() => {
    const values = new Set(tunnels)
    if (editor?.remoteUserTunnel) values.add(editor.remoteUserTunnel)
    return [...values]
  }, [editor, tunnels])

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
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 31)
    setEditor({ isNew: true, originalName: '', name, ...readEditor(entry), entry: null })
    setDirty(false)
    setFormError('')
  }
  const updateEditor = (patch: Partial<GatewayEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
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
    if (!editor.localInterface.trim()) {
      setFormError(isEnglish ? 'Select the local interface for the gateway.' : '请选择网关的本地接口。')
      return
    }
    if (interfaces.length > 0 && !interfaces.includes(editor.localInterface)) {
      setFormError(isEnglish ? 'Select a local interface that exists on this device.' : '请选择设备上已存在的本地接口。')
      return
    }
    if (!validLocalIp(editor.localIp.trim())) {
      setFormError(isEnglish ? 'Local IP must include a mask, for example 192.168.240.1/24.' : '本地 IP 需为接口地址并包含掩码，例如 192.168.240.1/24。')
      return
    }
    if (editor.remoteUserTunnel && tunnels.length > 0 && !tunnels.includes(editor.remoteUserTunnel)) {
      setFormError(isEnglish ? 'Select a tunnel interface that exists on this device for remote user tunnel.' : '请选择设备上已存在的隧道接口作为远程用户隧道。')
      return
    }
    const authNames = new Set<string>()
    for (let index = 0; index < editor.clientAuthRows.length; index += 1) {
      const row = editor.clientAuthRows[index]
      const rowName = row.name.trim()
      if (!rowName) {
        setFormError(isEnglish ? `Enter a name for authentication entry ${index + 1}.` : `请填写第 ${index + 1} 条认证配置的名称。`)
        return
      }
      if (rowName.length > 31) {
        setFormError(isEnglish ? `Authentication entry name ${index + 1} must be at most 31 characters.` : `第 ${index + 1} 条认证配置名称最多 31 个字符。`)
        return
      }
      if (authNames.has(rowName.toLowerCase())) {
        setFormError(isEnglish ? `Authentication entry name “${rowName}” is duplicated.` : `认证配置名称“${rowName}”重复。`)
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
    }
    const tunnelNames = new Set<string>()
    for (let index = 0; index < editor.tunnelConfigRows.length; index += 1) {
      const row = editor.tunnelConfigRows[index]
      const rowName = row.name.trim()
      if (!rowName) {
        setFormError(isEnglish ? `Enter a name for remote user tunnel ${index + 1}.` : `请填写第 ${index + 1} 条远程用户隧道配置的名称。`)
        return
      }
      if (!validName(rowName) && rowName.length > 31) {
        setFormError(isEnglish ? `Remote user tunnel name “${rowName}” must be at most 31 characters.` : `远程用户隧道配置名称“${rowName}”最多 31 个字符。`)
        return
      }
      if (tunnelNames.has(rowName.toLowerCase())) {
        setFormError(isEnglish ? `Remote user tunnel name “${rowName}” is duplicated.` : `远程用户隧道配置名称“${rowName}”重复。`)
        return
      }
      tunnelNames.add(rowName.toLowerCase())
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
      if (!row.ipPool.trim()) {
        setFormError(isEnglish ? `Enter at least one IP pool for remote user tunnel “${rowName}”.` : `请为远程用户隧道“${rowName}”至少填写一个 IP 地址池。`)
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      const tunnelIface = editor.remoteUserTunnel.trim()
      if (tunnelIface) {
        const bound = bindings.some((binding) => gpReadText(binding, 'tunnel-interface') === tunnelIface)
        if (!bound) {
          const bindingName = name.slice(0, 33)
          const existingBinding = bindings.find((binding) => (binding.attributes.name ?? '') === bindingName)
          const binding = existingBinding ? cloneElement(existingBinding) : emptyElement('entry', { name: bindingName })
          gpSetText(binding, 'tunnel-interface', tunnelIface)
          let bindingLocal = gpChild(binding, 'local-address')
          if (!bindingLocal) {
            bindingLocal = emptyElement('local-address')
            binding.children.push(bindingLocal)
          }
          gpSetText(bindingLocal, 'interface', editor.localInterface.trim())
          const bindBase = `/config/devices/entry[@name='${DEVICE_NAME}']/network/tunnel/global-protect-gateway`
          await unwrap(
            window.pa.executeRawApi(
              existingBinding
                ? { action: 'edit', xpath: `${bindBase}/entry[@name='${bindingName.replace(/'/g, '&apos;')}']`, element: serializeElement(binding) }
                : { action: 'set', xpath: bindBase, element: serializeElement(binding) }
            )
          )
        }
      }
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `GlobalProtect gateway “${name}” created (not yet committed).` : `已创建 GlobalProtect 网关“${name}”（尚未提交）。`
          : isEnglish ? `GlobalProtect gateway “${name}” saved (not yet committed).` : `已保存 GlobalProtect 网关“${name}”（尚未提交）。`,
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

  const removeEntry = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete GlobalProtect Gateway' : '删除 GlobalProtect 网关',
      message: isEnglish ? `Delete GlobalProtect gateway “${name}”?` : `确定删除 GlobalProtect 网关“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Client configurations or portals referencing this gateway may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此网关的门户或客户端配置可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete Gateway' : '删除网关',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `GlobalProtect gateway “${name}” deleted (not yet committed).` : `已删除 GlobalProtect 网关“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  return (
    <div className="page gp-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > GlobalProtect > Gateways' : '网络 > GlobalProtect > 网关'}
        title={isEnglish ? 'GlobalProtect Gateways' : 'GlobalProtect 网关'}
        description={isEnglish ? 'Configure GlobalProtect gateways with local interface/TLS, client authentication entries and remote user tunnel configurations.' : '配置 GlobalProtect 网关：本地接口与 TLS、客户端认证配置，以及远程用户隧道（IP 地址池、DNS、用户/系统匹配）。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />
      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：GlobalProtect 网关编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load GlobalProtect gateways: ' : 'GlobalProtect 网关读取失败：'}{error}
          <button type="button" className="text-link gp-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel gp-panel">
        <div className="panel-toolbar gp-toolbar">
          <SearchInput value={query} onChange={setQuery} placeholder={isEnglish ? 'Search gateways, interfaces, auth profiles or IP pools...' : '搜索网关、接口、认证配置或地址池...'} />
          <div className="toolbar-meta gp-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} gateway(s)` : `共 ${filteredEntries.length} 个网关`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add GlobalProtect Gateway' : '新建 GlobalProtect 网关'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Globe size={26} />}
            title={query ? (isEnglish ? 'No matching gateways' : '没有匹配的网关') : (isEnglish ? 'No GlobalProtect gateways yet' : '还没有 GlobalProtect 网关')}
            description={query ? (isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。') : (isEnglish ? 'Create a gateway by choosing its local interface, optional TLS service profile and client authentication entries.' : '新建网关时选择本地接口、可选的 SSL/TLS 服务配置，并添加客户端认证与远程用户隧道配置。')}
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>{isEnglish ? 'Add GlobalProtect Gateway' : '新建 GlobalProtect 网关'}</Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table gp-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Gateway Name' : '网关名称'}</th>
                  <th>{isEnglish ? 'Local Address / TLS' : '本地地址 / TLS'}</th>
                  <th>{isEnglish ? 'Remote User Tunnel' : '远程用户隧道'}</th>
                  <th>{isEnglish ? 'Client Authentication' : '客户端认证'}</th>
                  <th>{isEnglish ? 'Tunnel Configs' : '隧道配置'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const data = readEditor(entry)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="gp-name">
                          <span className="gp-icon"><Globe size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td>
                        <div className="gp-kv">
                          <code className="gp-code">{data.localInterface || '—'}</code>
                          <small>{data.ipFamily === 'ipv4_ipv6' ? 'IPv4 + IPv6' : data.ipFamily}{data.localIp ? ` · ${data.localIp}` : ''}{data.sslProfile ? ` · TLS ${data.sslProfile}` : ''}</small>
                        </div>
                      </td>
                      <td>{data.remoteUserTunnel ? <code className="gp-code">{data.remoteUserTunnel}</code> : <span className="muted">—</span>}</td>
                      <td>
                        {data.clientAuthRows.length > 0 ? (
                          <div className="gp-chips">
                            {data.clientAuthRows.slice(0, 2).map((row) => <Badge tone="blue" key={row.originalName || row.name}>{row.name} · {row.authProfile}</Badge>)}
                            {data.clientAuthRows.length > 2 ? <span className="gp-more">+{data.clientAuthRows.length - 2}</span> : null}
                          </div>
                        ) : <span className="muted">{isEnglish ? 'Not configured' : '未配置'}</span>}
                      </td>
                      <td>
                        {data.tunnelConfigRows.length > 0 ? (
                          <div className="gp-kv">
                            <span>{isEnglish ? `${data.tunnelConfigRows.length} config(s)` : `${data.tunnelConfigRows.length} 条配置`}</span>
                            <small>{data.tunnelConfigRows.map((row) => row.ipPool || '—').slice(0, 2).join(' / ')}</small>
                          </div>
                        ) : <span className="muted">{isEnglish ? 'Not configured' : '未配置'}</span>}
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyEntry(entry)} disabled={offline || loading}><Copy size={15} /></IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}><Pencil size={15} /></IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeEntry(entry)} disabled={offline || loading}><Trash2 size={15} /></IconButton>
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
        title={editor ? (editor.isNew ? (isEnglish ? 'Add GlobalProtect Gateway' : '新建 GlobalProtect 网关') : (isEnglish ? `Edit “${editor.name}”` : `编辑 GlobalProtect 网关“${editor.name}”`)) : ''}
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={980}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="gp-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>{isEnglish ? 'Cancel' : '取消'}</Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>{isEnglish ? 'Save GlobalProtect Gateway' : '保存 GlobalProtect 网关'}</Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="gp-editor">
            <section className="gp-section">
              <div className="gp-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <div className="gp-basic-grid">
                <Field label={isEnglish ? 'Gateway Name' : '网关名称'} required hint={isEnglish ? 'Start with a letter, up to 31 letters, numbers, ".", "_" and "-", for example GP-GW-HQ.' : '需以字母开头，最多 31 个字符，仅支持字母、数字、点、下划线和短横线，例如 GP-GW-HQ。'}>
                  <TextInput value={editor.name} autoFocus={editor.isNew} disabled={!editor.isNew} spellCheck={false} autoComplete="off" maxLength={31} placeholder={isEnglish ? 'for example GP-GW-HQ' : '例如 GP-GW-HQ'} onChange={(event) => updateEditor({ name: event.target.value })} />
                </Field>
              </div>
            </section>

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'Local Address & TLS' : '本地地址与 TLS'}</h3>
                  <p>{isEnglish ? 'Choose the local interface and IP family; optional IPv4/IPv6 must match an address on the interface (include the mask). SSL/TLS service profiles come from Device > Certificate Management.' : '选择本地接口与地址族；可选本地 IP 需与接口地址匹配并包含掩码。SSL/TLS 服务配置来自 设备 > 证书管理。'}</p>
                </div>
              </div>
              <div className="gp-local-grid">
                <Field label={isEnglish ? 'Local Interface' : '本地接口'} required>
                  <SelectInput value={editor.localInterface} aria-label={isEnglish ? 'Local interface' : '本地接口'} onChange={(event) => updateEditor({ localInterface: event.target.value })}>
                    <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
                    {interfaceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'IP Address Family' : 'IP 地址族'}>
                  <SelectInput value={editor.ipFamily} aria-label={isEnglish ? 'IP address family' : 'IP 地址族'} onChange={(event) => updateEditor({ ipFamily: event.target.value })}>
                    {IP_FAMILIES.map((item) => <option key={item.value} value={item.value}>{isEnglish ? item.label : item.labelZh}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Local IP (optional)' : '本地 IP（可选）'} hint={isEnglish ? 'Only for interfaces with multiple addresses; include the mask.' : '仅接口有多个地址时填写，需包含掩码。'}>
                  <TextInput value={editor.localIp} spellCheck={false} autoComplete="off" placeholder="192.168.240.1/24" aria-label={isEnglish ? 'Local IP' : '本地 IP'} onChange={(event) => updateEditor({ localIp: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'SSL/TLS Service Profile' : 'SSL/TLS 服务配置'} hint={isEnglish ? 'Optional; select from existing profiles.' : '可选；从已有 SSL/TLS 服务配置中选择。'}>
                  <SelectInput value={editor.sslProfile} aria-label={isEnglish ? 'SSL/TLS service profile' : 'SSL/TLS 服务配置'} onChange={(event) => updateEditor({ sslProfile: event.target.value })}>
                    <option value="">{isEnglish ? 'Not set (optional)' : '未设置（可选）'}</option>
                    {sslOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Certificate Profile (optional)' : '证书配置文件（可选）'} hint={isEnglish ? 'Certificate profile used to authenticate clients.' : '用于验证客户端证书的配置文件名称。'}>
                  <TextInput value={editor.certProfile} spellCheck={false} autoComplete="off" placeholder={isEnglish ? 'Certificate profile name' : '证书配置文件名称'} aria-label={isEnglish ? 'Certificate profile' : '证书配置文件'} onChange={(event) => updateEditor({ certProfile: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Remote User Tunnel' : '远程用户隧道'} hint={isEnglish ? 'Optional tunnel interface for remote users. If no GlobalProtect gateway tunnel binding exists for it, saving automatically creates one (name = gateway name, local interface from this gateway).' : '可选的远程用户隧道接口；若该接口尚无 GlobalProtect 网关隧道绑定，保存时会自动创建绑定（名称=网关名称、本地接口取本网关本地接口）。'}>
                  <SelectInput value={editor.remoteUserTunnel} aria-label={isEnglish ? 'Remote user tunnel' : '远程用户隧道'} onChange={(event) => updateEditor({ remoteUserTunnel: event.target.value })}>
                    <option value="">{isEnglish ? 'Not set (optional)' : '未设置（可选）'}</option>
                    {tunnelOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
              </div>
              {interfaces.length === 0 ? <Notice tone="warning">{isEnglish ? 'No interfaces were found; create an interface under Network > Interfaces first.' : '尚未找到可用接口，请先到 网络 > 接口 创建接口。'}</Notice> : null}
            </section>

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'Client Authentication' : '客户端认证'}</h3>
                  <p>{isEnglish ? 'Add one or more authentication entries; each entry selects an OS and an existing authentication profile.' : '添加一个或多个认证条目：每个条目选择客户端系统与已有认证配置文件。'}</p>
                </div>
              </div>
              <GpClientAuthEditor rows={editor.clientAuthRows} onChange={(rows) => updateEditor({ clientAuthRows: rows })} authProfiles={authProfiles} isEnglish={isEnglish} allowUseDefaultBrowser={false} />
            </section>

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'Remote User Tunnel Configurations' : '远程用户隧道配置'}</h3>
                  <p>{isEnglish ? 'Define source-user/OS matching, IP pools, DNS servers and DNS suffixes for GlobalProtect clients.' : '为 GlobalProtect 客户端配置源用户/系统匹配、IP 地址池、DNS 服务器与 DNS 后缀。'}</p>
                </div>
              </div>
              <GpTunnelConfigEditor rows={editor.tunnelConfigRows} onChange={(rows) => updateEditor({ tunnelConfigRows: rows })} isEnglish={isEnglish} />
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="gp-editor-note">
              {isEnglish ? 'Advanced gateway options such as roles, security restrictions, DHCP, HIP notifications, satellite tunnel and existing client-auth extra fields are preserved when editing. Remote user tunnel bindings are reused when already present.' : '编辑已有网关时，角色、安全限制、DHCP、HIP 通知、卫星隧道及认证条目中未展示的高级字段会原样保留；远程用户隧道已有绑定时会直接复用。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
