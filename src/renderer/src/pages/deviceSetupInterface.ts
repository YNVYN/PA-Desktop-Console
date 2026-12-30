import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ipaddr from 'ipaddr.js'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  buildXPath,
  cloneElement,
  emptyElement,
  emptyRootForSteps,
  findElementAtPath,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { messageOf, unwrap } from '../lib/api'
import { useApp } from '../lib/app-context'
import { schemaPathToSteps } from '../lib/webuiConfig'
import type { SetupSaveResult } from './DeviceSetupData'
import {
  applyChoiceSelectionAt,
  applyTreeDiff,
  updateLeafAtPath,
  xmlEqual
} from './DeviceSetupXml'

const MANAGEMENT_INTERFACE_SCHEMA = 'devices.entry.deviceconfig.system'

export type ManagementInterfaceType = 'static' | 'dhcp-client'
export type ManagementInterfaceIpv6Type = 'static' | 'dynamic'

export interface ManagementInterfaceServiceOption {
  field: string
  en: string
  zh: string
  defaultDisabled: boolean
  group: 'admin' | 'network'
}

/**
 * The management interface stores service state as `disable-*` booleans. The
 * WebUI renders them inverted (checked means the service is enabled), so the
 * editor does the same while still writing the original XML field names.
 */
export const MANAGEMENT_INTERFACE_SERVICES: ManagementInterfaceServiceOption[] = [
  { field: 'disable-http', en: 'HTTP', zh: 'HTTP', defaultDisabled: true, group: 'admin' },
  { field: 'disable-https', en: 'HTTPS', zh: 'HTTPS', defaultDisabled: false, group: 'admin' },
  { field: 'disable-telnet', en: 'Telnet', zh: 'Telnet', defaultDisabled: true, group: 'admin' },
  { field: 'disable-ssh', en: 'SSH', zh: 'SSH', defaultDisabled: false, group: 'admin' },
  { field: 'disable-http-ocsp', en: 'HTTP OCSP', zh: 'HTTP OCSP', defaultDisabled: true, group: 'network' },
  { field: 'disable-icmp', en: 'Ping', zh: 'Ping', defaultDisabled: false, group: 'network' },
  { field: 'disable-snmp', en: 'SNMP', zh: 'SNMP', defaultDisabled: true, group: 'network' },
  { field: 'disable-userid-service', en: 'User-ID', zh: 'User-ID', defaultDisabled: true, group: 'network' },
  { field: 'disable-userid-syslog-listener-ssl', en: 'User-ID Syslog Listener-SSL', zh: 'User-ID Syslog Listener-SSL', defaultDisabled: true, group: 'network' },
  { field: 'disable-userid-syslog-listener-udp', en: 'User-ID Syslog Listener-UDP', zh: 'User-ID Syslog Listener-UDP', defaultDisabled: true, group: 'network' }
]

export const MANAGEMENT_INTERFACE_SPEED_OPTIONS = [
  'auto-negotiate',
  '10Mbps-half-duplex',
  '10Mbps-full-duplex',
  '100Mbps-half-duplex',
  '100Mbps-full-duplex',
  '1Gbps-half-duplex',
  '1Gbps-full-duplex'
]

export const MANAGEMENT_INTERFACE_DUID_OPTIONS = [
  { value: 'duid-type-llt', en: 'DUID-LLT', zh: 'DUID-LLT' },
  { value: 'duid-type-ll', en: 'DUID-LL', zh: 'DUID-LL' }
]

export interface ManagementInterfacePermittedIp {
  name: string
  description: string
}

export interface ManagementInterfaceValues {
  speedDuplex: string
  mtu: string
  type: ManagementInterfaceType
  ipAddress: string
  netmask: string
  defaultGateway: string
  dhcpSendHostname: boolean
  dhcpSendClientId: boolean
  ipv6Enable: boolean
  ipv6Type: ManagementInterfaceIpv6Type
  ipv6Address: string
  ipv6GwType: ManagementInterfaceIpv6Type
  ipv6DefaultGateway: string
  ipv6NonTemporaryAddress: boolean
  ipv6TemporaryAddress: boolean
  ipv6RapidCommit: boolean
  ipv6DuidType: string
  services: Record<string, boolean>
  permittedIps: ManagementInterfacePermittedIp[]
}

export type ManagementInterfaceTextField =
  | 'speedDuplex'
  | 'mtu'
  | 'ipAddress'
  | 'netmask'
  | 'defaultGateway'
  | 'ipv6Address'
  | 'ipv6DefaultGateway'
  | 'ipv6DuidType'

export type ManagementInterfaceToggleField =
  | 'ipv6Enable'
  | 'dhcpSendHostname'
  | 'dhcpSendClientId'
  | 'ipv6NonTemporaryAddress'
  | 'ipv6TemporaryAddress'
  | 'ipv6RapidCommit'

export type ManagementInterfaceChoiceField = 'type' | 'ipv6Type' | 'ipv6GwType'

export type ManagementInterfaceErrorKey =
  | 'mtu'
  | 'ipAddress'
  | 'netmask'
  | 'defaultGateway'
  | 'ipv6Address'
  | 'ipv6DefaultGateway'
  | 'permittedIps'

const TEXT_FIELD_PATHS: Record<ManagementInterfaceTextField, string[]> = {
  speedDuplex: ['speed-duplex'],
  mtu: ['mtu'],
  ipAddress: ['ip-address'],
  netmask: ['netmask'],
  defaultGateway: ['default-gateway'],
  ipv6Address: ['ipv6-address'],
  ipv6DefaultGateway: ['ipv6-default-gateway'],
  ipv6DuidType: ['ipv6-type', 'dynamic', 'duid-type']
}

const TOGGLE_FIELD_PATHS: Record<ManagementInterfaceToggleField, string[]> = {
  ipv6Enable: ['ipv6-enable'],
  dhcpSendHostname: ['type', 'dhcp-client', 'send-hostname'],
  dhcpSendClientId: ['type', 'dhcp-client', 'send-client-id'],
  ipv6NonTemporaryAddress: ['ipv6-type', 'dynamic', 'non-temporary-address'],
  ipv6TemporaryAddress: ['ipv6-type', 'dynamic', 'temporary-address'],
  ipv6RapidCommit: ['ipv6-type', 'dynamic', 'rapid-commit']
}

const CHOICE_FIELDS: Record<ManagementInterfaceChoiceField, { path: string[]; branches: string[] }> = {
  type: { path: ['type'], branches: ['static', 'dhcp-client'] },
  ipv6Type: { path: ['ipv6-type'], branches: ['static', 'dynamic'] },
  ipv6GwType: { path: ['ipv6-gw-type'], branches: ['static', 'dynamic'] }
}

function segmentPath(tags: string[]): Array<{ tag: string }> {
  return tags.map((tag) => ({ tag }))
}

function readText(root: XmlElement | null, tags: string[]): string {
  if (!root) return ''
  return findElementAtPath(root, tags)?.text.trim() ?? ''
}

function readBoolean(root: XmlElement | null, tags: string[], defaultValue: boolean): boolean {
  const value = readText(root, tags)
  if (!value) return defaultValue
  return ['yes', 'true', '1'].includes(value.toLowerCase())
}

function readChoice<T extends string>(
  root: XmlElement | null,
  tags: string[],
  branches: T[],
  defaultValue: T
): T {
  if (!root) return defaultValue
  const node = findElementAtPath(root, tags)
  if (!node) return defaultValue
  return branches.find((branch) => node.children.some((child) => child.tag === branch)) ?? defaultValue
}

function readPermittedIps(root: XmlElement | null): ManagementInterfacePermittedIp[] {
  if (!root) return []
  const list = findElementAtPath(root, ['permitted-ip'])
  if (!list) return []
  return list.children
    .filter((child) => child.tag === 'entry')
    .map((entry) => ({
      name: entry.attributes.name ?? '',
      description: entry.children.find((child) => child.tag === 'description')?.text.trim() ?? ''
    }))
}

export function readManagementInterface(root: XmlElement | null): ManagementInterfaceValues {
  const services: Record<string, boolean> = {}
  for (const service of MANAGEMENT_INTERFACE_SERVICES) {
    const disabled = readBoolean(root, ['service', service.field], service.defaultDisabled)
    services[service.field] = !disabled
  }
  return {
    speedDuplex: readText(root, ['speed-duplex']) || 'auto-negotiate',
    mtu: readText(root, ['mtu']) || '1500',
    type: readChoice<ManagementInterfaceType>(root, ['type'], ['static', 'dhcp-client'], 'static'),
    ipAddress: readText(root, ['ip-address']),
    netmask: readText(root, ['netmask']),
    defaultGateway: readText(root, ['default-gateway']),
    dhcpSendHostname: readBoolean(root, ['type', 'dhcp-client', 'send-hostname'], true),
    dhcpSendClientId: readBoolean(root, ['type', 'dhcp-client', 'send-client-id'], false),
    ipv6Enable: readBoolean(root, ['ipv6-enable'], true),
    ipv6Type: readChoice<ManagementInterfaceIpv6Type>(root, ['ipv6-type'], ['static', 'dynamic'], 'static'),
    ipv6Address: readText(root, ['ipv6-address']),
    ipv6GwType: readChoice<ManagementInterfaceIpv6Type>(root, ['ipv6-gw-type'], ['static', 'dynamic'], 'static'),
    ipv6DefaultGateway: readText(root, ['ipv6-default-gateway']),
    ipv6NonTemporaryAddress: readBoolean(root, ['ipv6-type', 'dynamic', 'non-temporary-address'], true),
    ipv6TemporaryAddress: readBoolean(root, ['ipv6-type', 'dynamic', 'temporary-address'], false),
    ipv6RapidCommit: readBoolean(root, ['ipv6-type', 'dynamic', 'rapid-commit'], false),
    ipv6DuidType: readText(root, ['ipv6-type', 'dynamic', 'duid-type']) || 'duid-type-llt',
    services,
    permittedIps: readPermittedIps(root)
  }
}

export function setManagementInterfaceText(
  root: XmlElement,
  field: ManagementInterfaceTextField,
  value: string
): void {
  updateLeafAtPath(root, null, segmentPath(TEXT_FIELD_PATHS[field]), value, false)
}

export function setManagementInterfaceToggle(
  root: XmlElement,
  field: ManagementInterfaceToggleField,
  checked: boolean
): void {
  updateLeafAtPath(root, null, segmentPath(TOGGLE_FIELD_PATHS[field]), checked ? 'yes' : 'no', false)
}

export function setManagementInterfaceChoice(
  root: XmlElement,
  field: ManagementInterfaceChoiceField,
  value: string
): void {
  const definition = CHOICE_FIELDS[field]
  applyChoiceSelectionAt(root, segmentPath(definition.path), definition.branches, value || null)
}

export function setManagementInterfaceService(
  root: XmlElement,
  field: string,
  enabled: boolean
): void {
  const service = MANAGEMENT_INTERFACE_SERVICES.find((item) => item.field === field)
  if (!service) return
  updateLeafAtPath(root, null, segmentPath(['service', service.field]), enabled ? 'no' : 'yes', false)
}

function permittedList(root: XmlElement): XmlElement {
  let list = findElementAtPath(root, ['permitted-ip'])
  if (!list) {
    list = emptyElement('permitted-ip')
    root.children.push(list)
  }
  return list
}

function permittedEntries(root: XmlElement): XmlElement[] {
  return permittedList(root).children.filter((child) => child.tag === 'entry')
}

export function addPermittedIp(root: XmlElement, name: string, description: string): void {
  const entry = emptyElement('entry', { name })
  const trimmedDescription = description.trim()
  if (trimmedDescription) {
    entry.children.push({ ...emptyElement('description'), text: trimmedDescription })
  }
  permittedList(root).children.push(entry)
}

export function updatePermittedIp(
  root: XmlElement,
  index: number,
  patch: { name?: string; description?: string }
): void {
  const entry = permittedEntries(root)[index]
  if (!entry) return
  if (patch.name !== undefined) entry.attributes.name = patch.name
  if (patch.description !== undefined) {
    const existing = entry.children.find((child) => child.tag === 'description')
    const value = patch.description
    if (existing) {
      existing.text = value
    } else if (value) {
      entry.children.push({ ...emptyElement('description'), text: value })
    }
  }
}

export function removePermittedIp(root: XmlElement, index: number): void {
  const list = findElementAtPath(root, ['permitted-ip'])
  if (!list) return
  const entries = list.children.filter((child) => child.tag === 'entry')
  const target = entries[index]
  if (!target) return
  list.children = list.children.filter((child) => child !== target)
  if (!list.children.some((child) => child.tag === 'entry')) {
    root.children = root.children.filter((child) => child !== list)
  }
}

function isValidIPv4(value: string): boolean {
  return ipaddr.IPv4.isValid(value.trim())
}

function isValidNetmask(value: string): boolean {
  const trimmed = value.trim()
  if (!isValidIPv4(trimmed)) return false
  const octets = trimmed.split('.').map((part) => Number(part))
  const bits = octets.map((part) => part.toString(2).padStart(8, '0')).join('')
  return /^1+0*$/.test(bits)
}

function isValidIPv6(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  try {
    if (trimmed.includes('/')) {
      const [address, prefix] = ipaddr.parseCIDR(trimmed)
      const prefixLength = Number(prefix)
      return address.kind() === 'ipv6' && Number.isInteger(prefixLength) && prefixLength >= 0 && prefixLength <= 128
    }
    return ipaddr.IPv6.isValid(trimmed)
  } catch {
    return false
  }
}

export function validateManagementInterface(
  values: ManagementInterfaceValues,
  isEnglish: boolean
): Partial<Record<ManagementInterfaceErrorKey, string>> {
  const errors: Partial<Record<ManagementInterfaceErrorKey, string>> = {}
  if (values.mtu !== '') {
    const numeric = Number(values.mtu)
    if (!Number.isInteger(numeric) || numeric < 576 || numeric > 9216) {
      errors.mtu = isEnglish ? 'Use a whole number from 576 to 9216.' : '请输入 576 到 9216 的整数。'
    }
  }
  if (values.ipAddress && !isValidIPv4(values.ipAddress)) {
    errors.ipAddress = isEnglish ? 'Enter a valid IPv4 address.' : '请输入有效的 IPv4 地址。'
  }
  if (values.netmask && !isValidNetmask(values.netmask)) {
    errors.netmask = isEnglish ? 'Enter a valid IPv4 netmask.' : '请输入有效的 IPv4 子网掩码。'
  }
  if (values.defaultGateway && !isValidIPv4(values.defaultGateway)) {
    errors.defaultGateway = isEnglish ? 'Enter a valid IPv4 address.' : '请输入有效的 IPv4 地址。'
  }
  if (values.ipv6Address && !isValidIPv6(values.ipv6Address)) {
    errors.ipv6Address = isEnglish ? 'Enter a valid IPv6 address (optional /prefix).' : '请输入有效的 IPv6 地址（可带前缀长度）。'
  }
  if (values.ipv6DefaultGateway && !isValidIPv6(values.ipv6DefaultGateway)) {
    errors.ipv6DefaultGateway = isEnglish ? 'Enter a valid IPv6 address.' : '请输入有效的 IPv6 地址。'
  }
  const names = values.permittedIps.map((entry) => entry.name.trim())
  if (names.some((name) => name === '')) {
    errors.permittedIps = isEnglish ? 'Every permitted IP address needs a value.' : '每个允许的 IP 地址都需要填写值。'
  } else if (new Set(names).size !== names.length) {
    errors.permittedIps = isEnglish ? 'Permitted IP addresses must be unique.' : '允许的 IP 地址不能重复。'
  }
  return errors
}

export function enabledManagementServiceLabels(
  values: ManagementInterfaceValues,
  isEnglish: boolean
): string[] {
  return MANAGEMENT_INTERFACE_SERVICES
    .filter((service) => values.services[service.field])
    .map((service) => (isEnglish ? service.en : service.zh))
}

async function fetchManagementInterfaceRoot(steps: PathStep[]): Promise<XmlElement | null> {
  const result = await unwrap(
    window.pa.executeRawApi({ action: 'get', xpath: buildXPath(steps) })
  )
  return parseConfigResponse(result.raw, steps)
}

async function fetchManagementInterfaceRootForSave(steps: PathStep[]): Promise<XmlElement> {
  try {
    return (await fetchManagementInterfaceRoot(steps)) ?? emptyRootForSteps(steps)
  } catch (error) {
    if (isMissingNodeError(error)) return emptyRootForSteps(steps)
    throw error
  }
}

export interface ManagementInterfaceEditor {
  loading: boolean
  error: string
  offline: boolean
  dirty: boolean
  values: ManagementInterfaceValues
  setText: (field: ManagementInterfaceTextField, value: string) => void
  setToggle: (field: ManagementInterfaceToggleField, checked: boolean) => void
  setChoice: (field: ManagementInterfaceChoiceField, value: string) => void
  setService: (field: string, enabled: boolean) => void
  addPermittedIp: (name: string, description: string) => void
  updatePermittedIp: (index: number, patch: { name?: string; description?: string }) => void
  removePermittedIp: (index: number) => void
  save: () => Promise<SetupSaveResult>
  reset: () => void
  reload: () => void
}

/**
 * Shared editor state for the Setup > Interfaces management row. It reads and
 * writes the complete `deviceconfig.system` scope, merging only the fields the
 * user actually changed so unknown XML and concurrent fields are preserved.
 */
export function useManagementInterfaceEditor(
  isEnglish: boolean,
  refreshToken = 0
): ManagementInterfaceEditor {
  const { offline, session } = useApp()
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo(() => schemaPathToSteps(MANAGEMENT_INTERFACE_SCHEMA, vsys), [vsys])
  const xpath = useMemo(() => (steps ? buildXPath(steps) : null), [steps])
  const baselineRef = useRef<XmlElement | null>(null)
  const draftRef = useRef<XmlElement | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [loadVersion, setLoadVersion] = useState(0)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let cancelled = false
    if (!steps || !xpath) {
      setError(isEnglish ? 'Unable to map the management interface scope.' : '无法映射管理接口作用域。')
      setLoading(false)
      return () => {
        cancelled = true
      }
    }
    setLoading(true)
    setError('')
    if (offline) {
      const empty = emptyRootForSteps(steps)
      baselineRef.current = empty
      draftRef.current = cloneElement(empty)
      setRevision((value) => value + 1)
      setLoading(false)
      return () => {
        cancelled = true
      }
    }
    void (async () => {
      try {
        const root = (await fetchManagementInterfaceRoot(steps)) ?? emptyRootForSteps(steps)
        if (cancelled) return
        baselineRef.current = root
        draftRef.current = cloneElement(root)
        setRevision((value) => value + 1)
      } catch (failure) {
        if (cancelled) return
        setError(messageOf(failure))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
    // `refreshToken` intentionally retriggers a read; `steps` changes with vsys.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [steps, xpath, loadVersion, refreshToken, offline, isEnglish])

  const draft = draftRef.current
  const baseline = baselineRef.current
  const dirty = Boolean(baseline && draft && !xmlEqual(baseline, draft))
  const values = readManagementInterface(draft)

  const mutate = useCallback(
    (updater: (root: XmlElement) => void): void => {
      if (offline) return
      const root = draftRef.current
      if (!root) return
      updater(root)
      setRevision((value) => value + 1)
    },
    [offline]
  )

  const setText = useCallback(
    (field: ManagementInterfaceTextField, value: string): void => {
      mutate((root) => setManagementInterfaceText(root, field, value))
    },
    [mutate]
  )

  const setToggle = useCallback(
    (field: ManagementInterfaceToggleField, checked: boolean): void => {
      mutate((root) => setManagementInterfaceToggle(root, field, checked))
    },
    [mutate]
  )

  const setChoice = useCallback(
    (field: ManagementInterfaceChoiceField, value: string): void => {
      mutate((root) => setManagementInterfaceChoice(root, field, value))
    },
    [mutate]
  )

  const setService = useCallback(
    (field: string, enabled: boolean): void => {
      mutate((root) => setManagementInterfaceService(root, field, enabled))
    },
    [mutate]
  )

  const addIp = useCallback(
    (name: string, description: string): void => {
      mutate((root) => addPermittedIp(root, name, description))
    },
    [mutate]
  )

  const updateIp = useCallback(
    (index: number, patch: { name?: string; description?: string }): void => {
      mutate((root) => updatePermittedIp(root, index, patch))
    },
    [mutate]
  )

  const removeIp = useCallback(
    (index: number): void => {
      mutate((root) => removePermittedIp(root, index))
    },
    [mutate]
  )

  const save = useCallback(async (): Promise<SetupSaveResult> => {
    if (!steps || !xpath) {
      return {
        status: 'error',
        message: isEnglish ? 'The management interface scope is not mapped.' : '未映射管理接口作用域。'
      }
    }
    const baselineTree = baselineRef.current
    const draftTree = draftRef.current
    if (!baselineTree || !draftTree) {
      return {
        status: 'error',
        message: isEnglish ? 'The interface form is not loaded yet.' : '接口表单尚未加载完成。'
      }
    }
    if (offline) {
      return {
        status: 'error',
        message: isEnglish ? 'The device is offline; editing is disabled.' : '设备未连接，配置编辑已禁用。'
      }
    }
    if (xmlEqual(baselineTree, draftTree)) return { status: 'clean' }
    try {
      const fresh = await fetchManagementInterfaceRootForSave(steps)
      if (!applyTreeDiff(fresh, baselineTree, draftTree)) return { status: 'clean' }
      await unwrap(
        window.pa.executeRawApi({
          action: 'edit',
          xpath,
          element: serializeElement(fresh)
        })
      )
      baselineRef.current = cloneElement(draftTree)
      setRevision((value) => value + 1)
      return { status: 'saved' }
    } catch (failure) {
      return { status: 'error', message: messageOf(failure) }
    }
  }, [isEnglish, offline, steps, xpath])

  const reset = useCallback((): void => {
    const baselineTree = baselineRef.current
    if (!baselineTree) return
    draftRef.current = cloneElement(baselineTree)
    setRevision((value) => value + 1)
  }, [])

  const reload = useCallback((): void => {
    setLoadVersion((value) => value + 1)
  }, [])

  return {
    loading,
    error,
    offline,
    dirty,
    values,
    setText,
    setToggle,
    setChoice,
    setService,
    addPermittedIp: addIp,
    updatePermittedIp: updateIp,
    removePermittedIp: removeIp,
    save,
    reset,
    reload
  }
}
