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
import { messageOf, unwrap } from '../lib/api'
import {
  applyEditor,
  defaultEditor,
  readEditor,
  validDnsValue,
  validLocalIp,
  validName,
  validPoolValue,
  type GatewayEditor
} from './GlobalProtectGatewaysPage'
import {
  collectGpInterfaceNames,
  collectTunnelNames,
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
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
type GatewayTab = 'general' | 'authentication' | 'agent' | 'satellite'
const TABS: Array<{ key: GatewayTab; en: string; zh: string }> = [
  { key: 'general', en: 'General', zh: '常规' },
  { key: 'authentication', en: 'Authentication', zh: '认证' },
  { key: 'agent', en: 'Agent', zh: 'Agent' },
  { key: 'satellite', en: 'Satellite', zh: '卫星' }
]
const IP_FAMILIES = [
  { value: 'ipv4', en: 'IPv4 Only', zh: '仅 IPv4' },
  { value: 'ipv6', en: 'IPv6 Only', zh: '仅 IPv6' },
  { value: 'ipv4_ipv6', en: 'IPv4 and IPv6', zh: 'IPv4 与 IPv6' }
]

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
    entry: null
  }
}

export function ClassicGlobalProtectGatewaysPage(): JSX.Element {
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
    []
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
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<GatewayEditor | null>(null)
  const [activeTab, setActiveTab] = useState<GatewayTab>('general')
  const [tunnelSelection, setTunnelSelection] = useState<number[]>([])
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
        const ifaceSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }]
        const tunnelSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }, { key: 'tunnel' }, { key: 'units' }]
        const bindingSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'tunnel' }, { key: 'global-protect-gateway' }]
        setInterfaces(collectGpInterfaceNames(parseConfigResponse(ifaceResult.raw, ifaceSteps)))
        setTunnels(collectTunnelNames(parseConfigResponse(tunnelResult.raw, tunnelSteps)))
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
    setActiveTab('general')
    setTunnelSelection([])
    setFormError('')
    setDirty(false)
  }
  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, ...readEditor(entry), entry: cloneElement(entry) })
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
          await unwrap(window.pa.executeRawApi(existingBinding
            ? { action: 'edit', xpath: `${bindBase}/entry[@name='${bindingName.replace(/'/g, '&apos;')}']`, element: serializeElement(binding) }
            : { action: 'set', xpath: bindBase, element: serializeElement(binding) }))
        }
      }
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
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
      for (const entry of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']` }))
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
  const tunnelOptions = useMemo(() => [...new Set([editor?.remoteUserTunnel, ...tunnels].filter((value): value is string => Boolean(value)))], [editor?.remoteUserTunnel, tunnels])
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
            {editor.logSetting ? <option value={editor.logSetting}>{editor.logSetting}</option> : null}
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

  const agentTab = editor ? (
    <>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Tunnel Settings' : '隧道设置'}</legend>
        <CwFormRow label={isEnglish ? 'Tunnel Interface' : '隧道接口'}>
          <select id="cw-gpgw-tunnel" className="cwui-select" value={editor.remoteUserTunnel} onChange={(event) => updateEditor({ remoteUserTunnel: event.target.value })}>
            <option value="">{isEnglish ? 'None' : '无'}</option>
            {tunnelOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </CwFormRow>
      </fieldset>
      <div className="cwui-section-title">{isEnglish ? 'Remote User Tunnel Configs' : '远程用户隧道配置'}</div>
      <div className="cwui-auth-grid-wrap">
        <table className="cwui-auth-grid cwui-gpgw-tunnel-grid">
          <thead>
            <tr>
              <th className="cwui-check-head" />
              <th>{isEnglish ? 'CONFIG NAME' : '配置名称'}</th>
              <th>{isEnglish ? 'SOURCE USER' : '源用户'}</th>
              <th>OS</th>
              <th>{isEnglish ? 'DNS SERVERS' : 'DNS 服务器'}</th>
              <th>{isEnglish ? 'DNS SUFFIXES' : 'DNS 后缀'}</th>
              <th>{isEnglish ? 'IP POOLS' : 'IP 地址池'}</th>
              <th>{isEnglish ? 'NO DIRECT ACCESS' : '禁止直连本地网络'}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {editor.tunnelConfigRows.length === 0 ? (
              <tr><td colSpan={9} className="cwui-auth-empty" /></tr>
            ) : editor.tunnelConfigRows.map((row, index) => (
              <tr key={`${row.originalName}-${index}`} className={tunnelSelection.includes(index) ? 'is-selected' : undefined}>
                <td className="cwui-check-cell"><input type="checkbox" className="cwui-row-check" checked={tunnelSelection.includes(index)} onChange={(event) => setTunnelSelection((current) => event.target.checked ? [...new Set([...current, index])] : current.filter((item) => item !== index))} /></td>
                <td><input className="cwui-input" value={row.name} spellCheck={false} aria-label={isEnglish ? 'Tunnel config name' : '隧道配置名称'} onChange={(event) => updateTunnelRow(index, { name: event.target.value })} /></td>
                <td><input className="cwui-input" value={row.sourceUser} spellCheck={false} aria-label={isEnglish ? 'Tunnel config source user' : '隧道配置源用户'} onChange={(event) => updateTunnelRow(index, { sourceUser: event.target.value })} /></td>
                <td><input className="cwui-input" value={row.os} spellCheck={false} aria-label={isEnglish ? 'Tunnel config OS' : '隧道配置客户端系统'} onChange={(event) => updateTunnelRow(index, { os: event.target.value })} /></td>
                <td><input className="cwui-input" value={row.dnsServer} spellCheck={false} aria-label={isEnglish ? 'Tunnel config DNS server' : '隧道配置 DNS 服务器'} onChange={(event) => updateTunnelRow(index, { dnsServer: event.target.value })} /></td>
                <td><input className="cwui-input" value={row.dnsSuffix} spellCheck={false} aria-label={isEnglish ? 'Tunnel config DNS suffix' : '隧道配置 DNS 后缀'} onChange={(event) => updateTunnelRow(index, { dnsSuffix: event.target.value })} /></td>
                <td><input className="cwui-input" value={row.ipPool} spellCheck={false} aria-label={isEnglish ? 'Tunnel config IP pool' : '隧道配置 IP 地址池'} onChange={(event) => updateTunnelRow(index, { ipPool: event.target.value })} /></td>
                <td><input type="checkbox" checked={row.noDirectAccess} aria-label={isEnglish ? 'No direct access' : '禁止直连本地网络'} onChange={(event) => updateTunnelRow(index, { noDirectAccess: event.target.checked })} /></td>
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
                  <button key={tab.key} type="button" role="tab" aria-selected={activeTab === tab.key} className={`cwui-vtab ${activeTab === tab.key ? 'is-active' : ''}`} onClick={() => { setActiveTab(tab.key); setTunnelSelection([]) }}>{isEnglish ? tab.en : tab.zh}</button>
                ))}
              </div>
              <div className="cwui-vtab-content">
                {activeTab === 'general' ? <div className="cwui-form">{generalTab}</div> : null}
                {activeTab === 'authentication' ? <div className="cwui-form">{authenticationTab}</div> : null}
                {activeTab === 'agent' ? <div className="cwui-form">{agentTab}</div> : null}
                {activeTab === 'satellite' ? placeholderTab('satellite') : null}
                {formError ? <div className="cwui-form-error">{formError}</div> : null}
              </div>
            </div>
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
