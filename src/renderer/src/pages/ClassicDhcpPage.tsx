import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, FileDown, X } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { parseDhcpAllocationResponse, type DhcpAllocationRow } from '../lib/dhcpAllocation'
import { messageOf, unwrap } from '../lib/api'
import {
  applyRole,
  buildRelay,
  buildServer,
  childOf,
  defaultRelay,
  defaultServer,
  hasPredefinedOptionConflict,
  interfaceNames,
  nextKey,
  readRelay,
  readServer,
  removeChildren,
  validIpv4,
  validIpv6,
  validMac,
  validPoolValue,
  validateCustomOptions,
  type CustomOptionDraft,
  type CustomOptionType,
  type LeaseMode,
  type RelayEditor,
  type ServerEditor,
  type ServerMode
} from './DhcpPage'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar,
  CwTagInput
} from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDhcpPage.css'
import './classic-network-detail.css'

const DEVICE_NAME = 'localhost.localdomain'


const DHCP_BASE_XPATH = `/config/devices/entry[@name='${DEVICE_NAME}']/network/dhcp/interface`
const IFACE_BASE_XPATH = `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface`
const DHCP_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'dhcp' },
  { key: 'interface' }
]
const IFACE_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'interface' }
]

type DhcpTab = 'server' | 'relay'

interface ServerRow {
  entry: XmlElement
  name: string
  data: ServerEditor
}

interface RelayRow {
  entry: XmlElement
  name: string
  data: RelayEditor
}

export function ClassicDhcpPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [tab, setTab] = useState<DhcpTab>('server')
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [serverEditor, setServerEditor] = useState<ServerEditor | null>(null)
  const [relayEditor, setRelayEditor] = useState<RelayEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [serverTab, setServerTab] = useState<'lease' | 'options'>('lease')
  const [poolDraft, setPoolDraft] = useState('')
  const [allocation, setAllocation] = useState<{ interfaceName: string; rows: DhcpAllocationRow[]; message: string; loading: boolean; error: string } | null>(null)
  const showAdvanced = true

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const missingAsEmpty = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const [dhcpResult, ifaceResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: DHCP_BASE_XPATH })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: IFACE_BASE_XPATH })).catch(missingAsEmpty)
        ])
        if (cancelled) return
        const parsed = parseConfigResponse(dhcpResult.raw, DHCP_STEPS)
        const parsedIfaces = parseConfigResponse(ifaceResult.raw, IFACE_STEPS)
        setEntries(
          (parsed?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
        setInterfaces(parsedIfaces ? interfaceNames(parsedIfaces) : [])
        setSelectedKeys([])
      } catch (loadError) {
        if (cancelled) return
        setError(messageOf(loadError))
        setEntries([])
        setInterfaces([])
        setSelectedKeys([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const serverEntries = useMemo(() => entries.filter((entry) => Boolean(childOf(entry, 'server'))), [entries])
  const relayEntries = useMemo(() => entries.filter((entry) => Boolean(childOf(entry, 'relay'))), [entries])
  const serverCandidates = useMemo(
    () => interfaces.filter((name) => !entries.some((entry) => entry.attributes.name === name && childOf(entry, 'server'))),
    [entries, interfaces]
  )
  const relayCandidates = useMemo(
    () => interfaces.filter((name) => !entries.some((entry) => entry.attributes.name === name && childOf(entry, 'relay'))),
    [entries, interfaces]
  )
  const allInterfaceOptions = useMemo(() => {
    const values = new Set(interfaces)
    if (relayEditor) {
      for (const row of relayEditor.ipv6Servers) if (row.iface.trim()) values.add(row.iface.trim())
    }
    if (serverEditor?.inheritSource.trim()) values.add(serverEditor.inheritSource.trim())
    return [...values].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
  }, [interfaces, relayEditor, serverEditor])

  const needle = query.trim().toLowerCase()
  const serverRows = useMemo<ServerRow[]>(
    () =>
      serverEntries
        .map((entry) => ({ entry, name: entry.attributes.name ?? '', data: readServer(entry) }))
        .filter((row) => {
          if (!needle) return true
          return [
            row.name,
            row.data.mode,
            row.data.gateway,
            row.data.dnsPrimary,
            row.data.dnsSecondary,
            row.data.pools.join(' '),
            row.data.reserved.map((item) => item.ip).join(' ')
          ]
            .join(' ')
            .toLowerCase()
            .includes(needle)
        }),
    [needle, serverEntries]
  )
  const relayRows = useMemo<RelayRow[]>(
    () =>
      relayEntries
        .map((entry) => ({ entry, name: entry.attributes.name ?? '', data: readRelay(entry) }))
        .filter((row) => {
          if (!needle) return true
          return [
            row.name,
            row.data.ipv4Servers.join(' '),
            row.data.ipv6Servers.map((item) => item.address).join(' ')
          ]
            .join(' ')
            .toLowerCase()
            .includes(needle)
        }),
    [needle, relayEntries]
  )

  const activeEntries = tab === 'server' ? serverEntries : relayEntries
  const activeCandidates = tab === 'server' ? serverCandidates : relayCandidates
  const selectedEntries = useMemo(
    () => activeEntries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')),
    [activeEntries, selectedKeys]
  )

  const switchTab = (next: DhcpTab): void => {
    if (next === tab) return
    setTab(next)
    setSelectedKeys([])
  }

  const closeEditor = (): void => {
    if (saving) return
    setServerEditor(null)
    setRelayEditor(null)
    setFormError('')
  }

  const openCreateServer = (): void => {
    if (serverCandidates.length === 0) return
    setServerEditor(defaultServer(serverCandidates[0]))
    setPoolDraft('')
    setRelayEditor(null)
    setServerTab('lease')
    setFormError('')
  }

  const openEditServer = (entry: XmlElement, tab: 'lease' | 'options' = 'lease'): void => {
    setServerEditor(readServer(entry))
    setPoolDraft('')
    setRelayEditor(null)
    setServerTab(tab)
    setFormError('')
  }

  const openCreateRelay = (): void => {
    if (relayCandidates.length === 0) return
    setRelayEditor(defaultRelay(relayCandidates[0]))
    setServerEditor(null)
    setFormError('')
  }

  const openEditRelay = (entry: XmlElement): void => {
    setRelayEditor(readRelay(entry))
    setServerEditor(null)
    setFormError('')
  }

  const updateServer = (patch: Partial<ServerEditor>): void => {
    setServerEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const updateRelay = (patch: Partial<RelayEditor>): void => {
    setRelayEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const updateCustomOption = (key: string, patch: Partial<CustomOptionDraft>): void => {
    setServerEditor((current) =>
      current
        ? { ...current, customOptions: current.customOptions.map((row) => (row.key === key ? { ...row, ...patch } : row)) }
        : current
    )
    setFormError('')
  }

  const saveServer = async (): Promise<void> => {
    if (!serverEditor || saving || offline) return
    const editor = serverEditor
    const interfaceName = editor.interfaceName.trim()
    if (!interfaceName) {
      setFormError(isEnglish ? 'Select an interface.' : '请选择接口。')
      return
    }
    if (editor.isNewRole && !serverCandidates.includes(interfaceName)) {
      setFormError(isEnglish ? 'Select an interface that does not already have a DHCP server.' : '请选择尚未配置 DHCP 服务器的接口。')
      return
    }
    const existingEntry = editor.entry ?? entries.find((entry) => entry.attributes.name === interfaceName) ?? null
    if (existingEntry && childOf(existingEntry, 'relay') && readRelay(existingEntry).ipv4Enabled) {
      setFormError(isEnglish ? 'An interface can have either an IPv4 DHCP server or an IPv4 DHCP relay, not both.' : '同一接口只能配置 IPv4 DHCP 服务器或 IPv4 DHCP 中继之一。')
      return
    }
    if (!editor.inheritSource.trim() && editor.pools.length === 0 && editor.reserved.filter((row) => row.ip.trim()).length === 0) {
      setFormError(isEnglish ? 'A DHCP server needs at least an IP pool or a reserved address.' : 'DHCP 服务器至少需要配置 IP 地址池或保留地址。')
      return
    }
    if (editor.leaseMode === 'timeout') {
      const timeout = Number(editor.leaseTimeout.trim())
      if (!Number.isInteger(timeout) || timeout < 0 || timeout > 1000000) {
        setFormError(isEnglish ? 'Lease timeout must be a whole number from 0 to 1000000 minutes.' : '租约超时必须为 0–1000000 的整数分钟。')
        return
      }
    }
    if (editor.gateway.trim() && !validIpv4(editor.gateway)) {
      setFormError(isEnglish ? 'Gateway must be a valid IPv4 address.' : '网关必须是有效的 IPv4 地址。')
      return
    }
    if (editor.subnetMask.trim() && !validIpv4(editor.subnetMask)) {
      setFormError(isEnglish ? 'Subnet mask must be a valid IPv4 address.' : '子网掩码必须是有效的 IPv4 地址。')
      return
    }
    const ipChecks: Array<[string, string]> = [
      [isEnglish ? 'Primary DNS' : '主 DNS', editor.dnsPrimary],
      [isEnglish ? 'Secondary DNS' : '备用 DNS', editor.dnsSecondary],
      [isEnglish ? 'Primary WINS' : '主 WINS', editor.winsPrimary],
      [isEnglish ? 'Secondary WINS' : '备用 WINS', editor.winsSecondary],
      [isEnglish ? 'Primary NIS' : '主 NIS', editor.nisPrimary],
      [isEnglish ? 'Secondary NIS' : '备用 NIS', editor.nisSecondary],
      [isEnglish ? 'Primary NTP' : '主 NTP', editor.ntpPrimary],
      [isEnglish ? 'Secondary NTP' : '备用 NTP', editor.ntpSecondary],
      ['POP3', editor.pop3],
      ['SMTP', editor.smtp]
    ]
    for (const [label, value] of ipChecks) {
      if (value.trim() && !validIpv4(value)) {
        setFormError(isEnglish ? `${label}: must be a valid IPv4 address.` : `${label}：必须是有效的 IPv4 地址。`)
        return
      }
    }
    if (editor.dnsSuffix.trim().length > 63) {
      setFormError(isEnglish ? 'The DNS suffix can be up to 63 characters.' : 'DNS 后缀最多 63 个字符。')
      return
    }
    if (editor.pools.some((value) => !validPoolValue(value))) {
      setFormError(isEnglish ? 'Each pool entry must be an IPv4 address, IPv4 range, or IPv4 subnet.' : '每个地址池条目必须是 IPv4 地址、IPv4 范围或 IPv4 子网。')
      return
    }
    const reservedIps = new Set<string>()
    for (const row of editor.reserved) {
      const ip = row.ip.trim()
      if (!validIpv4(ip)) {
        setFormError(isEnglish ? 'Each reserved address must be a valid IPv4 address.' : '每个保留地址都必须是有效的 IPv4 地址。')
        return
      }
      if (reservedIps.has(ip)) {
        setFormError(isEnglish ? `Reserved address ${ip} is duplicated.` : `保留地址 ${ip} 重复。`)
        return
      }
      reservedIps.add(ip)
      if (row.mac.trim() && !validMac(row.mac)) {
        setFormError(isEnglish ? 'Reserved MAC addresses must use the format xx:xx:xx:xx:xx:xx.' : '保留地址的 MAC 格式需为 xx:xx:xx:xx:xx:xx。')
        return
      }
      if (row.description.trim().length > 255) {
        setFormError(isEnglish ? 'Reserved descriptions can be up to 255 characters.' : '保留地址描述最多 255 个字符。')
        return
      }
    }
    const customError = validateCustomOptions(editor, isEnglish)
    if (customError) {
      setFormError(customError)
      return
    }
    if (hasPredefinedOptionConflict(editor)) {
      const proceed = await confirm({
        title: isEnglish ? 'DHCP Option Code Warning' : 'DHCP 选项代码警告',
        message: isEnglish
          ? 'Custom option code overlaps with a predefined DHCP option code. Do you want to continue?'
          : '自定义选项代码与预定义 DHCP 选项代码重叠。是否继续？',
        confirmLabel: isEnglish ? 'Continue' : '继续'
      })
      if (!proceed) return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyRole(interfaceName, existingEntry, 'server', buildServer(editor))
      await unwrap(
        window.pa.executeRawApi(
          existingEntry
            ? { action: 'edit', xpath: `${DHCP_BASE_XPATH}/entry[@name='${interfaceName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }
            : { action: 'set', xpath: DHCP_BASE_XPATH, element: serializeElement(entry) }
        )
      )
      notify(isEnglish ? `DHCP server for ${interfaceName} saved (not yet committed).` : `已保存接口 ${interfaceName} 的 DHCP 服务器（尚未提交）。`, 'success')
      setServerEditor(null)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const saveRelay = async (): Promise<void> => {
    if (!relayEditor || saving || offline) return
    const editor = relayEditor
    const interfaceName = editor.interfaceName.trim()
    if (!interfaceName) {
      setFormError(isEnglish ? 'Select an interface.' : '请选择接口。')
      return
    }
    if (editor.isNewRole && !relayCandidates.includes(interfaceName)) {
      setFormError(isEnglish ? 'Select an interface that does not already have a DHCP relay.' : '请选择尚未配置 DHCP 中继的接口。')
      return
    }
    const existingEntry = editor.entry ?? entries.find((entry) => entry.attributes.name === interfaceName) ?? null
    if (!editor.ipv4Enabled && !editor.ipv6Enabled) {
      setFormError(isEnglish ? 'Enable at least DHCPv4 or DHCPv6 relay.' : 'DHCP 中继至少需要启用 IPv4 或 IPv6 之一。')
      return
    }
    if (editor.ipv4Enabled && existingEntry && childOf(existingEntry, 'server')) {
      setFormError(isEnglish ? 'An interface can have either an IPv4 DHCP server or an IPv4 DHCP relay, not both.' : '同一接口只能配置 IPv4 DHCP 服务器或 IPv4 DHCP 中继之一。')
      return
    }
    if (editor.ipv4Enabled && editor.ipv4Servers.length === 0) {
      setFormError(isEnglish ? 'Add at least one DHCPv4 server address when IPv4 relay is enabled.' : '启用 DHCPv4 中继时至少添加一个 DHCPv4 服务器地址。')
      return
    }
    if (editor.ipv4Servers.length > 8) {
      setFormError(isEnglish ? 'A DHCPv4 relay can have at most 8 servers.' : 'DHCPv4 中继最多支持 8 个服务器。')
      return
    }
    if (editor.ipv4Servers.some((value) => !validIpv4(value))) {
      setFormError(isEnglish ? 'DHCPv4 relay servers must be valid IPv4 addresses.' : 'DHCPv4 中继服务器必须是有效的 IPv4 地址。')
      return
    }
    if (editor.ipv6Enabled && editor.ipv6Servers.filter((row) => row.address.trim()).length === 0) {
      setFormError(isEnglish ? 'Add at least one DHCPv6 server address when IPv6 relay is enabled.' : '启用 DHCPv6 中继时至少添加一个 DHCPv6 服务器地址。')
      return
    }
    if (editor.ipv6Servers.filter((row) => row.address.trim()).length > 8) {
      setFormError(isEnglish ? 'A DHCPv6 relay can have at most 8 servers.' : 'DHCPv6 中继最多支持 8 个服务器。')
      return
    }
    const seenV6 = new Set<string>()
    for (const row of editor.ipv6Servers) {
      const address = row.address.trim()
      if (!address) continue
      if (!validIpv6(address)) {
        setFormError(isEnglish ? 'DHCPv6 relay servers must be valid IPv6 addresses.' : 'DHCPv6 中继服务器必须是有效的 IPv6 地址。')
        return
      }
      if (seenV6.has(address)) {
        setFormError(isEnglish ? `DHCPv6 relay server ${address} is duplicated.` : `DHCPv6 中继服务器 ${address} 重复。`)
        return
      }
      seenV6.add(address)
      if (row.iface.trim() && !allInterfaceOptions.includes(row.iface.trim())) {
        setFormError(isEnglish ? 'Select an existing outgoing interface for the DHCPv6 relay server.' : '请为 DHCPv6 中继服务器选择已存在的出接口。')
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyRole(interfaceName, existingEntry, 'relay', buildRelay(editor))
      await unwrap(
        window.pa.executeRawApi(
          existingEntry
            ? { action: 'edit', xpath: `${DHCP_BASE_XPATH}/entry[@name='${interfaceName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }
            : { action: 'set', xpath: DHCP_BASE_XPATH, element: serializeElement(entry) }
        )
      )
      notify(isEnglish ? `DHCP relay for ${interfaceName} saved (not yet committed).` : `已保存接口 ${interfaceName} 的 DHCP 中继（尚未提交）。`, 'success')
      setRelayEditor(null)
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
    const role = tab
    const roleLabel = role === 'server' ? (isEnglish ? 'DHCP server roles' : 'DHCP 服务器角色') : (isEnglish ? 'DHCP relay roles' : 'DHCP 中继角色')
    const ok = await confirm({
      title: isEnglish ? `Delete ${roleLabel}` : `删除${roleLabel}`,
      message: isEnglish ? `Delete ${selectedEntries.length} selected ${roleLabel}?` : `确定删除选中的 ${selectedEntries.length} 个${roleLabel}吗？`,
      details: isEnglish
        ? ['Only the selected roles are removed. Another DHCP role on the same interface is preserved.']
        : ['只会删除选中的角色；同一接口上的另一 DHCP 角色会保留。'],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of selectedEntries) {
        const name = entry.attributes.name ?? ''
        const otherRole = role === 'server' ? 'relay' : 'server'
        if (childOf(entry, otherRole)) {
          const updated = cloneElement(entry)
          removeChildren(updated, role)
          await unwrap(
            window.pa.executeRawApi({
              action: 'edit',
              xpath: `${DHCP_BASE_XPATH}/entry[@name='${name.replace(/'/g, '&apos;')}']`,
              element: serializeElement(updated)
            })
          )
        } else {
          await unwrap(
            window.pa.executeRawApi({
              action: 'delete',
              xpath: `${DHCP_BASE_XPATH}/entry[@name='${name.replace(/'/g, '&apos;')}']`
            })
          )
        }
      }
      notify(isEnglish ? `${selectedEntries.length} ${roleLabel} deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个${roleLabel}（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const modeLabel = (mode: ServerMode): string =>
    mode === 'enabled'
      ? isEnglish ? 'Enabled' : '启用'
      : mode === 'disabled'
        ? isEnglish ? 'Disabled' : '禁用'
        : isEnglish ? 'Auto' : '自动'

  const leaseSummary = (data: ServerEditor): string =>
    data.leaseMode === 'unlimited'
      ? isEnglish ? 'Unlimited' : '永久'
      : `${data.leaseTimeout} ${isEnglish ? 'min' : '分钟'}`

  const optionLines = (data: ServerEditor): string[] => {
    const lines: string[] = [`${isEnglish ? 'Lease' : '租约'}: ${leaseSummary(data)}`]
    if (data.dnsPrimary || data.dnsSecondary) lines.push(`DNS: ${[data.dnsPrimary, data.dnsSecondary].filter(Boolean).join(', ')}`)
    if (data.gateway) lines.push(`${isEnglish ? 'Gateway' : '网关'}: ${data.gateway}`)
    if (data.subnetMask) lines.push(`${isEnglish ? 'Subnet Mask' : '子网掩码'}: ${data.subnetMask}`)
    if (data.dnsSuffix) lines.push(`${isEnglish ? 'DNS Suffix' : 'DNS 后缀'}: ${data.dnsSuffix}`)
    if (data.ntpPrimary || data.ntpSecondary) lines.push(`NTP: ${[data.ntpPrimary, data.ntpSecondary].filter(Boolean).join(', ')}`)
    if (data.winsPrimary || data.winsSecondary) lines.push(`WINS: ${[data.winsPrimary, data.winsSecondary].filter(Boolean).join(', ')}`)
    if (data.nisPrimary || data.nisSecondary) lines.push(`NIS: ${[data.nisPrimary, data.nisSecondary].filter(Boolean).join(', ')}`)
    if (data.pop3) lines.push(`POP3: ${data.pop3}`)
    if (data.smtp) lines.push(`SMTP: ${data.smtp}`)
    if (data.customOptions.length > 0) lines.push(`${isEnglish ? 'Custom' : '自定义'}: ${data.customOptions.map((row) => row.name || row.code).join(', ')}`)
    return lines
  }

  const serverColumns = useMemo(
    () => [
      {
        key: 'name',
        label: isEnglish ? 'INTERFACE' : '接口',
        width: 140,
        render: (row: ServerRow) => (
          <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEditServer(row.entry) }}>{row.name}</button>
        )
      },
      { key: 'mode', label: isEnglish ? 'MODE' : '模式', width: 78, render: (row: ServerRow) => modeLabel(row.data.mode) },
      { key: 'probe', label: isEnglish ? 'PROBE IP' : '探测 IP', width: 78, render: (row: ServerRow) => row.data.probeIp ? 'yes' : 'no' },
      {
        key: 'options',
        label: isEnglish ? 'OPTIONS' : '选项',
        width: 290,
        multiline: true,
        render: (row: ServerRow) => (
          <div
            className="cwui-dhcp-options-cell is-clickable"
            role="button"
            tabIndex={0}
            title={isEnglish ? 'Open DHCP Options' : '打开 DHCP 选项'}
            onClick={() => openEditServer(row.entry, 'options')}
            onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openEditServer(row.entry, 'options') } }}
          >
            {optionLines(row.data).map((line, index) => <div key={`${line}-${index}`}>{line}</div>)}
          </div>
        )
      },
      {
        key: 'pools',
        label: isEnglish ? 'IP POOLS' : 'IP 地址池',
        width: 190,
        render: (row: ServerRow) => row.data.pools.length > 0 ? (
          <div>
            <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); void openAllocation(row.name) }}>{isEnglish ? 'View Allocation' : '查看分配'}</button>
            <div>{row.data.pools.join(', ')}</div>
          </div>
        ) : '—'
      },
      {
        key: 'reserved',
        label: isEnglish ? 'RESERVED' : '保留',
        width: 150,
        render: (row: ServerRow) => row.data.reserved.length > 0
          ? row.data.reserved.map((item) => `${item.ip}${item.mac ? ` (${item.mac})` : ''}`).join(', ')
          : '—'
      }
    ],
    [isEnglish]
  )

  const relayColumns = useMemo(
    () => [
      {
        key: 'name',
        label: isEnglish ? 'INTERFACE' : '接口',
        width: 140,
        render: (row: RelayRow) => (
          <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEditRelay(row.entry) }}>{row.name}</button>
        )
      },
      { key: 'ipv4enabled', label: isEnglish ? 'IPv4 ENABLED' : 'IPv4 启用', width: 90, render: (row: RelayRow) => row.data.ipv4Enabled ? 'yes' : 'no' },
      { key: 'ipv4servers', label: isEnglish ? 'IPv4 SERVERS' : 'IPv4 服务器', width: 200, render: (row: RelayRow) => row.data.ipv4Servers.length > 0 ? row.data.ipv4Servers.join(', ') : '—' },
      { key: 'ipv6enabled', label: isEnglish ? 'IPv6 ENABLED' : 'IPv6 启用', width: 90, render: (row: RelayRow) => row.data.ipv6Enabled ? 'yes' : 'no' },
      { key: 'ipv6servers', label: isEnglish ? 'IPv6 SERVERS' : 'IPv6 服务器', width: 220, render: (row: RelayRow) => row.data.ipv6Servers.length > 0 ? row.data.ipv6Servers.map((item) => `${item.address}${item.iface ? ` (${item.iface})` : ''}`).join(', ') : '—' }
    ],
    [isEnglish]
  )

  const openAllocation = async (interfaceName: string): Promise<void> => {
    setAllocation({ interfaceName, rows: [], message: '', loading: true, error: '' })
    try {
      const escapedName = interfaceName.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      const result = await unwrap(window.pa.executeRawApi({ action: 'op', command: `<show><dhcp><server><lease><interface>${escapedName}</interface></lease></server></dhcp></show>` }))
      const parsed = parseDhcpAllocationResponse(result.raw ?? '', interfaceName)
      setAllocation({ ...parsed, loading: false, error: '' })
    } catch (failure) {
      setAllocation({ interfaceName, rows: [], message: '', loading: false, error: messageOf(failure) })
    }
  }

  const exportCsv = (): void => {
    const csvCell = (value: string): string => `"${value.replace(/"/g, '""')}"`
    const header = tab === 'server'
      ? ['Interface', 'Mode', 'Probe IP', 'Options', 'IP Pools', 'Reserved']
      : ['Interface', 'IPv4 Enabled', 'IPv4 Servers', 'IPv6 Enabled', 'IPv6 Servers']
    const lines = tab === 'server'
      ? serverRows.map((row) => [
          row.name,
          modeLabel(row.data.mode),
          row.data.probeIp ? 'yes' : 'no',
          optionLines(row.data).join('; '),
          row.data.pools.join('; '),
          row.data.reserved.map((item) => `${item.ip}${item.mac ? ` (${item.mac})` : ''}`).join('; ')
        ])
      : relayRows.map((row) => [
          row.name,
          row.data.ipv4Enabled ? 'yes' : 'no',
          row.data.ipv4Servers.join('; '),
          row.data.ipv6Enabled ? 'yes' : 'no',
          row.data.ipv6Servers.map((item) => `${item.address}${item.iface ? ` (${item.iface})` : ''}`).join('; ')
        ])
    const blob = new Blob([[header.join(','), ...lines.map((line) => line.map(csvCell).join(','))].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = tab === 'server' ? 'dhcp-servers.csv' : 'dhcp-relays.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const actions = [
    {
      key: 'add',
      label: isEnglish ? 'Add' : '添加',
      icon: <CirclePlus size={14} />,
      onClick: tab === 'server' ? openCreateServer : openCreateRelay,
      disabled: offline || loading || activeCandidates.length === 0
    },
    {
      key: 'delete',
      label: isEnglish ? 'Delete' : '删除',
      icon: <CircleMinus size={14} />,
      onClick: () => void deleteSelected(),
      disabled: offline || selectedEntries.length === 0
    },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  const allocationDialog = allocation ? (
    <CwDialog
      title={isEnglish ? `DHCP Server IP Allocation - ${allocation.interfaceName}` : `DHCP 服务器 IP 分配 - ${allocation.interfaceName}`}
      isEnglish={isEnglish}
      width={600}
      onCancel={() => setAllocation(null)}
      onConfirm={() => setAllocation(null)}
      className="cwui-dhcp-allocation-dialog"
      footer={<button type="button" className="cwui-btn" onClick={() => setAllocation(null)}>{isEnglish ? 'Close' : '关闭'}</button>}
    >
      <div id="cw-dhcp-allocation-body" className="cwui-dhcp-allocation">
        {allocation.loading ? <div>{isEnglish ? 'Loading...' : '加载中...'}</div> : null}
        {!allocation.loading && allocation.error ? <div className="cwui-form-error">{allocation.error}</div> : null}
        {!allocation.loading && !allocation.error && allocation.rows.length === 0 ? (
          <div className="cwui-dhcp-allocation-empty">{allocation.message || (isEnglish ? 'No current IP allocations have been made' : '当前没有 IP 分配记录')}</div>
        ) : null}
        {!allocation.loading && !allocation.error && allocation.rows.length > 0 ? (
          <table className="cwui-auth-grid cwui-dhcp-allocation-table">
            <thead>
              <tr>
                <th>IP</th>
                <th>MAC</th>
                <th>{isEnglish ? 'STATE' : '状态'}</th>
                <th>{isEnglish ? 'DURATION' : '租期'}</th>
                <th>{isEnglish ? 'LEASE TIME' : '租约时间'}</th>
              </tr>
            </thead>
            <tbody>
              {allocation.rows.map((row, index) => (
                <tr key={`${row.ip}-${row.mac}-${index}`}>
                  <td>{row.ip}</td>
                  <td>{row.mac}</td>
                  <td>{row.state}</td>
                  <td>{row.duration}</td>
                  <td>{row.leaseTime}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </div>
    </CwDialog>
  ) : null

  const serverDialog = serverEditor ? (
    <CwDialog
      title={isEnglish ? 'DHCP Server' : 'DHCP 服务器'}
      isEnglish={isEnglish}
      onCancel={closeEditor}
      onConfirm={() => void saveServer()}
      confirmDisabled={saving}
      confirmLabel={isEnglish ? 'Save DHCP Server' : '保存 DHCP 服务器'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      width={700}
    >
      <div className="cwui-dhcp-dialog">
        <div className="cwui-dhcp-grid">
          <CwFormRow label={isEnglish ? 'Interface' : '接口'}>
            {serverEditor.isNewRole ? (
              <select className="cwui-select" value={serverEditor.interfaceName} onChange={(event) => updateServer({ interfaceName: event.target.value })}>
                {[...new Set([serverEditor.interfaceName, ...serverCandidates].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            ) : (
              <input className="cwui-input" value={serverEditor.interfaceName} disabled />
            )}
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Mode' : '模式'}>
            <select className="cwui-select" value={serverEditor.mode} onChange={(event) => updateServer({ mode: event.target.value as ServerMode })}>
              <option value="auto">{isEnglish ? 'Auto' : '自动'}</option>
              <option value="enabled">{isEnglish ? 'Enabled' : '启用'}</option>
              <option value="disabled">{isEnglish ? 'Disabled' : '禁用'}</option>
            </select>
          </CwFormRow>
        </div>
        <div className="cwui-dialog-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={serverTab === 'lease'} className={`cwui-dialog-tab ${serverTab === 'lease' ? 'is-active' : ''}`} onClick={() => setServerTab('lease')}>{isEnglish ? 'Lease' : '租约'}</button>
          <button type="button" role="tab" aria-selected={serverTab === 'options'} className={`cwui-dialog-tab ${serverTab === 'options' ? 'is-active' : ''}`} onClick={() => setServerTab('options')}>{isEnglish ? 'Options' : '选项'}</button>
        </div>
        {serverTab === 'lease' ? (
          <>
            <label className="cwui-check">
              <input type="checkbox" checked={serverEditor.probeIp} onChange={(event) => updateServer({ probeIp: event.target.checked })} />
              <span>{isEnglish ? 'Ping IP when allocating new IP' : '分配新 IP 时 Ping IP'}</span>
            </label>
            <div className="cwui-dhcp-grid">
              <CwFormRow label={isEnglish ? 'Lease' : '租约'}>
                <div className="cwui-dhcp-lease-options">
                  <label className="cwui-radio">
                    <input type="radio" name="cw-dhcp-lease-mode" checked={serverEditor.leaseMode === 'unlimited'} onChange={() => updateServer({ leaseMode: 'unlimited' as LeaseMode })} />
                    <span>{isEnglish ? 'Unlimited' : '永久'}</span>
                  </label>
                  <label className="cwui-radio">
                    <input type="radio" name="cw-dhcp-lease-mode" checked={serverEditor.leaseMode === 'timeout'} onChange={() => updateServer({ leaseMode: 'timeout' as LeaseMode })} />
                    <span>{isEnglish ? 'Timeout' : '超时'}</span>
                  </label>
                  {serverEditor.leaseMode === 'timeout' ? (
                    <input className="cwui-input cwui-dhcp-lease-timeout" aria-label={isEnglish ? 'Lease timeout in minutes' : '租约超时（分钟）'} value={serverEditor.leaseTimeout} inputMode="numeric" placeholder={isEnglish ? 'Minutes' : '分钟'} onChange={(event) => updateServer({ leaseTimeout: event.target.value.replace(/[^\d]/g, '') })} />
                  ) : null}
                </div>
              </CwFormRow>
            </div>
            <div className="cwui-dhcp-lease-grid">
              <div className="cwui-dhcp-pool-panel">
                <div className="cwui-dhcp-pool-title">
                  <span>{isEnglish ? 'IP POOLS' : 'IP 地址池'}</span>
                  <span className="cwui-dhcp-lease-hint">192.168.1.20, 192.168.1.0/24 or 192.168.1.10-192.168.1.20</span>
                </div>
                {serverEditor.pools.length > 0 ? (
                  <div className="cwui-dhcp-pool-list">
                    {serverEditor.pools.map((pool, index) => (
                      <div className="cwui-dhcp-pool-row" key={`${pool}-${index}`}>
                        <input className="cwui-input" value={pool} spellCheck={false} aria-label={isEnglish ? `IP pool ${index + 1}` : `IP 地址池 ${index + 1}`} placeholder="192.168.1.0/24" onChange={(event) => updateServer({ pools: serverEditor.pools.map((item, poolIndex) => poolIndex === index ? event.target.value : item) })} />
                        <button type="button" className="cwui-list-remove" aria-label={isEnglish ? `Remove IP pool ${index + 1}` : `移除 IP 地址池 ${index + 1}`} onClick={() => updateServer({ pools: serverEditor.pools.filter((_, poolIndex) => poolIndex !== index) })}><X size={11} /></button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="cwui-acl-help cwui-dhcp-empty-grid">{isEnglish ? 'No IP pools configured.' : '尚未配置 IP 地址池。'}</div>
                )}
                <div className="cwui-dhcp-subtable-add">
                  <input className="cwui-input" value={poolDraft} spellCheck={false} placeholder="192.168.1.0/24" onChange={(event) => setPoolDraft(event.target.value)} />
                  <button type="button" className="cwui-btn" disabled={!poolDraft.trim()} onClick={() => { const value = poolDraft.trim(); if (!value) return; updateServer({ pools: [...serverEditor.pools, value] }); setPoolDraft('') }}>
                    <CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}
                  </button>
                </div>
              </div>
              <div className="cwui-dhcp-reserved-panel">
                <div className="cwui-dhcp-reserved-head">
                  <span>{isEnglish ? 'RESERVED ADDRESS / MAC ADDRESS / DESCRIPTION' : '保留地址 / MAC 地址 / 描述'}</span>
                  <button type="button" className="cwui-btn" onClick={() => updateServer({ reserved: [...serverEditor.reserved, { key: nextKey('reserved'), ip: '', mac: '', description: '' }] })}>
                    <CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}
                  </button>
                </div>
                {serverEditor.reserved.length > 0 ? (
                  <table className="cwui-dhcp-reserved-table">
                    <thead>
                      <tr>
                        <th>{isEnglish ? 'RESERVED ADDRESS' : '保留地址'}</th>
                        <th>{isEnglish ? 'MAC ADDRESS' : 'MAC 地址'}</th>
                        <th>{isEnglish ? 'DESCRIPTION' : '描述'}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {serverEditor.reserved.map((row) => (
                        <tr key={row.key}>
                          <td><input className="cwui-input" value={row.ip} placeholder="192.168.1.50" spellCheck={false} onChange={(event) => updateServer({ reserved: serverEditor.reserved.map((item) => item.key === row.key ? { ...item, ip: event.target.value } : item) })} /></td>
                          <td><input className="cwui-input" value={row.mac} placeholder="aa:bb:cc:dd:ee:ff" spellCheck={false} onChange={(event) => updateServer({ reserved: serverEditor.reserved.map((item) => item.key === row.key ? { ...item, mac: event.target.value } : item) })} /></td>
                          <td><input className="cwui-input" value={row.description} placeholder={isEnglish ? 'Optional description' : '可选描述'} onChange={(event) => updateServer({ reserved: serverEditor.reserved.map((item) => item.key === row.key ? { ...item, description: event.target.value } : item) })} /></td>
                          <td><button type="button" className="cwui-list-remove" aria-label={isEnglish ? 'Remove reservation' : '移除保留地址'} onClick={() => updateServer({ reserved: serverEditor.reserved.filter((item) => item.key !== row.key) })}><X size={11} /></button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="cwui-acl-help cwui-dhcp-empty-grid">{isEnglish ? 'No reserved addresses.' : '尚未添加保留地址。'}</div>
                )}
              </div>
            </div>
                      </>
        ) : null}
        {serverTab === 'options' ? (
          <>
          <div className="cwui-dhcp-options-columns">
          <div className="cwui-dhcp-options-left">
            <CwFormRow label={isEnglish ? 'Inheritance Source' : '继承来源'}>
              <input className="cwui-input" value={serverEditor.inheritSource} list="cwui-dhcp-inherit-options" spellCheck={false} onChange={(event) => updateServer({ inheritSource: event.target.value })} />
              <datalist id="cwui-dhcp-inherit-options">
                {allInterfaceOptions.map((name) => <option key={name} value={name} />)}
              </datalist>
            </CwFormRow>
                    <fieldset className="cwui-fieldset">
          <legend>{isEnglish ? 'Network and DNS' : '网络与 DNS'}</legend>
          <div className="cwui-dhcp-grid">
            <CwFormRow label={isEnglish ? 'Gateway' : '网关'}>
              <input className="cwui-input" value={serverEditor.gateway} placeholder="192.168.1.1" spellCheck={false} onChange={(event) => updateServer({ gateway: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Subnet Mask' : '子网掩码'}>
              <input className="cwui-input" value={serverEditor.subnetMask} placeholder="255.255.255.0" spellCheck={false} onChange={(event) => updateServer({ subnetMask: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Primary DNS' : '主 DNS'}>
              <input className="cwui-input" value={serverEditor.dnsPrimary} placeholder="8.8.8.8" spellCheck={false} onChange={(event) => updateServer({ dnsPrimary: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Secondary DNS' : '备用 DNS'}>
              <input className="cwui-input" value={serverEditor.dnsSecondary} placeholder="1.1.1.1" spellCheck={false} onChange={(event) => updateServer({ dnsSecondary: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'DNS Suffix' : 'DNS 后缀'}>
              <input className="cwui-input" value={serverEditor.dnsSuffix} placeholder="example.com" spellCheck={false} onChange={(event) => updateServer({ dnsSuffix: event.target.value })} />
            </CwFormRow>
          </div>
        </fieldset>
        {showAdvanced ? (
          <fieldset className="cwui-fieldset">
            <legend>{isEnglish ? 'Advanced DHCP options (WINS, NIS, NTP, POP3, SMTP)' : '高级 DHCP 选项（WINS、NIS、NTP、POP3、SMTP）'}</legend>
            <div className="cwui-dhcp-grid">
              <CwFormRow label={isEnglish ? 'Primary WINS' : '主 WINS'}><input className="cwui-input" value={serverEditor.winsPrimary} spellCheck={false} onChange={(event) => updateServer({ winsPrimary: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Secondary WINS' : '备用 WINS'}><input className="cwui-input" value={serverEditor.winsSecondary} spellCheck={false} onChange={(event) => updateServer({ winsSecondary: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Primary NIS' : '主 NIS'}><input className="cwui-input" value={serverEditor.nisPrimary} spellCheck={false} onChange={(event) => updateServer({ nisPrimary: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Secondary NIS' : '备用 NIS'}><input className="cwui-input" value={serverEditor.nisSecondary} spellCheck={false} onChange={(event) => updateServer({ nisSecondary: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Primary NTP' : '主 NTP'}><input className="cwui-input" value={serverEditor.ntpPrimary} spellCheck={false} onChange={(event) => updateServer({ ntpPrimary: event.target.value })} /></CwFormRow>
              <CwFormRow label={isEnglish ? 'Secondary NTP' : '备用 NTP'}><input className="cwui-input" value={serverEditor.ntpSecondary} spellCheck={false} onChange={(event) => updateServer({ ntpSecondary: event.target.value })} /></CwFormRow>
              <CwFormRow label="POP3"><input className="cwui-input" value={serverEditor.pop3} spellCheck={false} onChange={(event) => updateServer({ pop3: event.target.value })} /></CwFormRow>
              <CwFormRow label="SMTP"><input className="cwui-input" value={serverEditor.smtp} spellCheck={false} onChange={(event) => updateServer({ smtp: event.target.value })} /></CwFormRow>
            </div>
          </fieldset>
        ) : null}
          </div>
          <div className="cwui-dhcp-options-right">
                    <fieldset className="cwui-fieldset">
          <legend>{isEnglish ? 'Custom DHCP Options' : '自定义 DHCP 选项'}</legend>
          <div className="cwui-dhcp-reserved-head">
            <span>{isEnglish ? 'Custom options' : '自定义选项'}</span>
            <button
              type="button"
              className="cwui-btn"
              onClick={() => updateServer({
                customOptions: [
                  ...serverEditor.customOptions,
                  { key: nextKey('dhcp-option'), name: '', code: '', vendorClass: '', inherited: false, type: 'ascii', values: [] }
                ]
              })}
            >
              <CirclePlus size={12} />{isEnglish ? 'Add Custom Option' : '添加自定义选项'}
            </button>
          </div>
          {serverEditor.customOptions.length > 0 ? (
            <table className="cwui-dhcp-reserved-table cwui-dhcp-custom-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Name' : '名称'}</th>
                  <th>{isEnglish ? 'Code' : '代码'}</th>
                  <th>{isEnglish ? 'Type' : '类型'}</th>
                  <th>{isEnglish ? 'Values' : '值'}</th>
                  <th>{isEnglish ? 'Vendor Class Identifier' : '厂商类别标识符'}</th>
                  <th>{isEnglish ? 'Inherited' : '继承'}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {serverEditor.customOptions.map((row) => (
                  <tr key={row.key}>
                    <td><input className="cwui-input" value={row.name} spellCheck={false} aria-label={isEnglish ? 'Custom option name' : '自定义选项名称'} onChange={(event) => updateCustomOption(row.key, { name: event.target.value })} /></td>
                    <td>
                      <input
                        className="cwui-input"
                        value={row.code}
                        inputMode="numeric"
                        aria-label={isEnglish ? 'Custom option code' : '自定义选项代码'}
                        onChange={(event) => {
                          const code = event.target.value.replace(/[^\d]/g, '')
                          updateCustomOption(row.key, code === '43' ? { code } : { code, vendorClass: '' })
                        }}
                      />
                    </td>
                    <td>
                      <select
                        className="cwui-select"
                        value={row.type}
                        disabled={row.inherited}
                        aria-label={isEnglish ? 'Custom option type' : '自定义选项类型'}
                        onChange={(event) => updateCustomOption(row.key, { type: event.target.value as CustomOptionType, values: [] })}
                      >
                        <option value="ip">IP</option>
                        <option value="ascii">ASCII</option>
                        <option value="hex">HEX</option>
                      </select>
                    </td>
                    <td>
                      {row.inherited ? (
                        <span className="cwui-muted">{isEnglish ? 'Inherited' : '继承'}</span>
                      ) : (
                        <CwTagInput
                          value={row.values}
                          onChange={(values) => updateCustomOption(row.key, { values })}
                          isEnglish={isEnglish}
                          placeholder={
                            row.type === 'ip'
                              ? isEnglish ? 'IPv4 then Enter' : '输入 IPv4 后回车'
                              : row.type === 'hex'
                                ? isEnglish ? 'Hex then Enter' : '输入十六进制后回车'
                                : isEnglish ? 'Text then Enter' : '输入文本后回车'
                          }
                        />
                      )}
                    </td>
                    <td>
                      <input
                        className="cwui-input"
                        value={row.vendorClass}
                        disabled={row.inherited || row.code.trim() !== '43'}
                        spellCheck={false}
                        placeholder={row.code.trim() === '43' ? 'PXEClient' : '—'}
                        aria-label={isEnglish ? 'Vendor Class Identifier' : '厂商类别标识符'}
                        onChange={(event) => updateCustomOption(row.key, { vendorClass: event.target.value })}
                      />
                    </td>
                    <td><input type="checkbox" checked={row.inherited} aria-label={isEnglish ? 'Inherited' : '继承'} onChange={(event) => updateCustomOption(row.key, { inherited: event.target.checked })} /></td>
                    <td><button type="button" className="cwui-list-remove" aria-label={isEnglish ? 'Remove custom option' : '移除自定义选项'} onClick={() => updateServer({ customOptions: serverEditor.customOptions.filter((item) => item.key !== row.key) })}><X size={11} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="cwui-acl-help">{isEnglish ? 'No custom DHCP options.' : '尚未添加自定义选项。'}</div>
          )}
          <div className="cwui-acl-help">
            {isEnglish
              ? 'Codes 1, 3, 4, 6, 15, 41, 44, 69 and 70 are predefined; if a value duplicates the matching existing option you will be asked to confirm. Vendor Class Identifier applies only to code 43.'
              : '代码 1、3、4、6、15、41、44、69、70 为预定义选项代码；当取值与对应已有选项重复时会提示确认。厂商类别标识符仅适用于代码 43。'}
          </div>
        </fieldset>
                    <div className="cwui-acl-help">{isEnglish ? 'Custom DHCP options already stored on this interface are preserved when the server is saved.' : '保存服务器时，接口上已有的自定义 DHCP 选项会原样保留。'}</div>
          </div>
          </div>
          </>
        ) : null}
        {formError ? <div className="cwui-form-error">{formError}</div> : null}
      </div>
    </CwDialog>
  ) : null

  const relayDialog = relayEditor ? (
    <CwDialog
      title={isEnglish ? 'DHCP Relay' : 'DHCP 中继'}
      isEnglish={isEnglish}
      onCancel={closeEditor}
      onConfirm={() => void saveRelay()}
      confirmDisabled={saving}
      confirmLabel={isEnglish ? 'Save DHCP Relay' : '保存 DHCP 中继'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      width={400}
    >
      <div className="cwui-dhcp-dialog">
        <CwFormRow label={isEnglish ? 'Interface' : '接口'}>
          {relayEditor.isNewRole ? (
            <select className="cwui-select" value={relayEditor.interfaceName} onChange={(event) => updateRelay({ interfaceName: event.target.value })}>
              {[...new Set([relayEditor.interfaceName, ...relayCandidates].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          ) : (
            <input className="cwui-input" value={relayEditor.interfaceName} disabled />
          )}
        </CwFormRow>
        <fieldset className="cwui-fieldset">
          <legend>DHCPv4</legend>
          <label className="cwui-check">
            <input type="checkbox" checked={relayEditor.ipv4Enabled} onChange={(event) => updateRelay({ ipv4Enabled: event.target.checked })} />
            <span>{isEnglish ? 'Enable DHCPv4 Relay' : '启用 DHCPv4 中继'}</span>
          </label>
          {relayEditor.ipv4Enabled ? (
            <CwFormRow label={isEnglish ? 'DHCPv4 Servers' : 'DHCPv4 服务器'}>
              <CwTagInput value={relayEditor.ipv4Servers} onChange={(ipv4Servers) => updateRelay({ ipv4Servers })} isEnglish={isEnglish} placeholder="10.0.0.10" />
            </CwFormRow>
          ) : null}
        </fieldset>
        <fieldset className="cwui-fieldset">
          <legend>DHCPv6</legend>
          <label className="cwui-check">
            <input type="checkbox" checked={relayEditor.ipv6Enabled} onChange={(event) => updateRelay({ ipv6Enabled: event.target.checked })} />
            <span>{isEnglish ? 'Enable DHCPv6 Relay' : '启用 DHCPv6 中继'}</span>
          </label>
          {relayEditor.ipv6Enabled ? (
            <>
              <div className="cwui-dhcp-reserved-head">
                <span>{isEnglish ? 'DHCPv6 Servers' : 'DHCPv6 服务器'}</span>
                <button type="button" className="cwui-btn" onClick={() => updateRelay({ ipv6Servers: [...relayEditor.ipv6Servers, { key: nextKey('relay-v6'), address: '', iface: '' }] })}>
                  <CirclePlus size={12} />{isEnglish ? 'Add DHCPv6 Server' : '添加 DHCPv6 服务器'}
                </button>
              </div>
              {relayEditor.ipv6Servers.length > 0 ? (
                <table className="cwui-dhcp-reserved-table">
                  <thead>
                    <tr>
                      <th>{isEnglish ? 'Server IPv6 Address' : '服务器 IPv6 地址'}</th>
                      <th>{isEnglish ? 'Outgoing Interface' : '出接口'}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {relayEditor.ipv6Servers.map((row) => (
                      <tr key={row.key}>
                        <td><input className="cwui-input" value={row.address} placeholder="2001:db8::10" spellCheck={false} onChange={(event) => updateRelay({ ipv6Servers: relayEditor.ipv6Servers.map((item) => item.key === row.key ? { ...item, address: event.target.value } : item) })} /></td>
                        <td>
                          <select className="cwui-select" value={row.iface} onChange={(event) => updateRelay({ ipv6Servers: relayEditor.ipv6Servers.map((item) => item.key === row.key ? { ...item, iface: event.target.value } : item) })}>
                            <option value="">{isEnglish ? 'Automatic' : '自动'}</option>
                            {[...new Set([row.iface, ...allInterfaceOptions].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                          </select>
                        </td>
                        <td><button type="button" className="cwui-list-remove" aria-label={isEnglish ? 'Remove DHCPv6 server' : '移除 DHCPv6 服务器'} onClick={() => updateRelay({ ipv6Servers: relayEditor.ipv6Servers.filter((item) => item.key !== row.key) })}><X size={11} /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="cwui-acl-help">{isEnglish ? 'No DHCPv6 servers.' : '尚未添加 DHCPv6 服务器。'}</div>
              )}
            </>
          ) : null}
        </fieldset>
        {formError ? <div className="cwui-form-error">{formError}</div> : null}
      </div>
    </CwDialog>
  ) : null

  return (
    <div className="cwui-page cwui-dhcp-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：DHCP 编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load DHCP configuration: ' : 'DHCP 配置读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-dhcp-tabs" role="tablist" aria-label={isEnglish ? 'DHCP roles' : 'DHCP 角色'}>
        <button type="button" role="tab" aria-selected={tab === 'server'} className={`cwui-dhcp-tab ${tab === 'server' ? 'is-active' : ''}`} onClick={() => switchTab('server')}>
          {isEnglish ? 'DHCP Server' : 'DHCP 服务器'}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'relay'} className={`cwui-dhcp-tab ${tab === 'relay' ? 'is-active' : ''}`} onClick={() => switchTab('relay')}>
          {isEnglish ? 'DHCP Relay' : 'DHCP 中继'}
        </button>
      </div>
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={tab === 'server' ? serverRows.length : relayRows.length} isEnglish={isEnglish} />
      </div>
      {tab === 'server' ? (
        <CwGrid
          groups={[{ columns: serverColumns }]}
          rows={serverRows}
          rowKey={(row) => row.name}
          selectedKeys={selectedKeys}
          onSelectKeys={setSelectedKeys}
          loading={loading}
          isEnglish={isEnglish}
        />
      ) : (
        <CwGrid
          groups={[{ columns: relayColumns }]}
          rows={relayRows}
          rowKey={(row) => row.name}
          selectedKeys={selectedKeys}
          onSelectKeys={setSelectedKeys}
          loading={loading}
          isEnglish={isEnglish}
        />
      )}
      <CwActionBar actions={actions} />
      {allocationDialog}
      {serverDialog}
      {relayDialog}
    </div>
  )
}
