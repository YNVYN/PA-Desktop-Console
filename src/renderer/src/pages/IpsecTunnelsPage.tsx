import type { JSX } from 'react'
import ipaddr from 'ipaddr.js'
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
import { panosSupportsFeature } from '../lib/panosVersion'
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
  MultiSelect,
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
export type IpsecChoice = 'auto-key' | 'manual-key' | 'global-protect-satellite'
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
  choice: IpsecChoice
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
  manualPeer: string
  manualLocalInterface: string
  manualLocalAddressType: 'ip' | 'floating-ip'
  manualLocalIp: string
  manualLocalSpi: string
  manualRemoteSpi: string
  manualNatTraversal: boolean
  manualProtocol: 'esp' | 'ah'
  manualAuthAlgorithm: string
  manualAuthKey: string
  manualAuthKeySet: boolean
  manualClearAuthKey: boolean
  manualEncryptionAlgorithm: string
  manualEncryptionKey: string
  manualEncryptionKeySet: boolean
  manualClearEncryptionKey: boolean
  manualSalt: string
  satellitePortal: string
  gpIpv6Preferred: boolean
  gpLocalInterface: string
  gpLocalAddressType: 'ip' | 'floating-ip'
  gpLocalIpv4: string
  gpLocalIpv6: string
  gpPublishConnectedRoutes: boolean
  gpPublishRoutes: string[]
  gpLocalCertificate: string
  gpCertificateProfile: string
  entry: XmlElement | null
}

export interface InterfaceAddressInfo {
  ipv4: string[]
  ipv6: string[]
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

function readMembers(parent: XmlElement | null | undefined, tag: string): string[] {
  const node = parent ? childOf(parent, tag) : null
  return (node?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

export function collectInterfaceInfo(tree: XmlElement): Record<string, InterfaceAddressInfo> {
  const out: Record<string, InterfaceAddressInfo> = {}
  const collectAddresses = (entry: XmlElement, info: InterfaceAddressInfo): void => {
    for (const child of entry.children) {
      if (child.tag === 'entry') continue
      if (child.tag === 'ip') {
        for (const ipEntry of child.children) {
          if (ipEntry.tag !== 'entry') continue
          const name = ipEntry.attributes.name?.trim()
          if (name && !name.includes(':')) info.ipv4.push(name)
        }
      }
      if (child.tag === 'ipv6') {
        const address = child.children.find((item) => item.tag === 'address')
        for (const ipEntry of address?.children ?? []) {
          if (ipEntry.tag !== 'entry') continue
          const name = ipEntry.attributes.name?.trim()
          if (name) info.ipv6.push(name)
        }
      }
      collectAddresses(child, info)
    }
  }
  const walk = (node: XmlElement): void => {
    for (const child of node.children) {
      if (child.tag === 'entry' && child.attributes.name) {
        const name = child.attributes.name
        const info = out[name] ?? { ipv4: [], ipv6: [] }
        collectAddresses(child, info)
        out[name] = {
          ipv4: [...new Set(info.ipv4)],
          ipv6: [...new Set(info.ipv6)]
        }
        continue
      }
      walk(child)
    }
  }
  walk(tree)
  return out
}

export function isIpLiteral(value: string): boolean {
  return ipaddr.isValid(value.trim())
}

export function validRoute(value: string): boolean {
  const text = value.trim()
  if (!text) return false
  try {
    ipaddr.parse(text)
    return true
  } catch {
    // Try a prefix form below.
  }
  try {
    ipaddr.parseCIDR(text)
    return true
  } catch {
    return false
  }
}

export function validGpLocalAddress(value: string, family: 'ipv4' | 'ipv6'): boolean {
  if (!value.trim()) return true
  try {
    const parsed = ipaddr.parseCIDR(value.trim())
    return parsed[0].kind() === family && parsed[1] >= 0
  } catch {
    return false
  }
}

export function readEditor(entry: XmlElement): Omit<IpsecEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  const autoKey = childOf(entry, 'auto-key')
  const manualKey = childOf(entry, 'manual-key')
  const satellite = childOf(entry, 'global-protect-satellite')
  const choice: IpsecChoice = manualKey ? 'manual-key' : satellite ? 'global-protect-satellite' : 'auto-key'
  const gatewayNode = autoKey ? childOf(autoKey, 'ike-gateway') : null
  const gatewayEntry = gatewayNode ? gatewayNode.children.find((child) => child.tag === 'entry' && child.attributes.name) : null
  const monitor = childOf(entry, 'tunnel-monitor')
  return {
    choice,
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
    monitorProfile: readText(monitor, 'tunnel-monitor-profile'),
    manualPeer: manualKey ? readText(childOf(manualKey, 'peer-address'), 'ip') : '',
    manualLocalInterface: manualKey ? readText(childOf(manualKey, 'local-address'), 'interface') : '',
    manualLocalAddressType: manualKey && childOf(childOf(manualKey, 'local-address'), 'floating-ip') ? 'floating-ip' : 'ip',
    manualLocalIp: manualKey
      ? readText(childOf(manualKey, 'local-address'), 'ip') || readText(childOf(manualKey, 'local-address'), 'floating-ip')
      : '',
    manualLocalSpi: manualKey ? readText(manualKey, 'local-spi') : '',
    manualRemoteSpi: manualKey ? readText(manualKey, 'remote-spi') : '',
    manualNatTraversal: manualKey ? readBool(manualKey, 'nat-traversal') : false,
    manualProtocol: manualProtocolOf(manualKey),
    manualAuthAlgorithm: manualAuthInfo(manualKey).algorithm,
    manualAuthKey: '',
    manualAuthKeySet: Boolean(manualAuthInfo(manualKey).key),
    manualClearAuthKey: false,
    manualEncryptionAlgorithm: manualEncryptionInfo(manualKey).algorithm,
    manualEncryptionKey: '',
    manualEncryptionKeySet: Boolean(manualEncryptionInfo(manualKey).key),
    manualClearEncryptionKey: false,
    manualSalt: manualEncryptionInfo(manualKey).salt,
    satellitePortal: satellite ? readText(satellite, 'portal-address') : '',
    gpIpv6Preferred: satellite ? readBool(satellite, 'ipv6-preferred') : false,
    gpLocalInterface: satellite ? readText(childOf(satellite, 'local-address'), 'interface') : '',
    gpLocalAddressType: satellite && childOf(childOf(satellite, 'local-address'), 'floating-ip') ? 'floating-ip' : 'ip',
    gpLocalIpv4: satellite
      ? readText(
          childOf(satellite, 'local-address')?.children.find((child) => child.tag === 'ip') ??
            childOf(satellite, 'local-address')?.children.find((child) => child.tag === 'floating-ip'),
          'ipv4'
        )
      : '',
    gpLocalIpv6: satellite
      ? readText(
          childOf(satellite, 'local-address')?.children.find((child) => child.tag === 'ip') ??
            childOf(satellite, 'local-address')?.children.find((child) => child.tag === 'floating-ip'),
          'ipv6'
        )
      : '',
    gpPublishConnectedRoutes: satellite ? readBool(childOf(satellite, 'publish-connected-routes'), 'enable') : false,
    gpPublishRoutes: satellite ? readMembers(satellite, 'publish-routes') : [],
    gpLocalCertificate: satellite ? readText(childOf(satellite, 'external-ca'), 'local-certificate') : '',
    gpCertificateProfile: satellite
      ? readText(childOf(satellite, 'external-ca'), 'certificate-profile')
      : ''
  }
}

export function defaultEditor(): Omit<IpsecEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  return {
    choice: 'auto-key',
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
    monitorProfile: '',
    manualPeer: '',
    manualLocalInterface: '',
    manualLocalAddressType: 'ip',
    manualLocalIp: '',
    manualLocalSpi: '',
    manualRemoteSpi: '',
    manualNatTraversal: false,
    manualProtocol: 'esp',
    manualAuthAlgorithm: 'sha256',
    manualAuthKey: '',
    manualAuthKeySet: false,
    manualClearAuthKey: false,
    manualEncryptionAlgorithm: 'aes-128-cbc',
    manualEncryptionKey: '',
    manualEncryptionKeySet: false,
    manualClearEncryptionKey: false,
    manualSalt: '',
    satellitePortal: '',
    gpIpv6Preferred: false,
    gpLocalInterface: '',
    gpLocalAddressType: 'ip',
    gpLocalIpv4: '',
    gpLocalIpv6: '',
    gpPublishConnectedRoutes: false,
    gpPublishRoutes: [],
    gpLocalCertificate: '',
    gpCertificateProfile: ''
  }
}

export const MANUAL_AUTH_ALGORITHMS = ['none', 'md5', 'sha1', 'sha256', 'sha384', 'sha512'] as const
export const MANUAL_AH_ALGORITHMS = ['md5', 'sha1', 'sha256', 'sha384', 'sha512'] as const
export const MANUAL_ENCRYPTION_ALGORITHMS = ['null', 'des', '3des', 'aes-128-cbc', 'aes-192-cbc', 'aes-256-cbc', 'aes-128-gcm', 'aes-256-gcm'] as const

const MANUAL_AUTH_SECTIONS: Record<string, number> = { md5: 4, sha1: 5, sha256: 8, sha384: 12, sha512: 16 }
const MANUAL_ENCRYPTION_SECTIONS: Record<string, number> = {
  des: 2,
  '3des': 6,
  'aes-128-cbc': 4,
  'aes-192-cbc': 6,
  'aes-256-cbc': 8,
  'aes-128-gcm': 4,
  'aes-256-gcm': 8
}

function manualProtocolOf(manualKey: XmlElement | null | undefined): 'esp' | 'ah' {
  if (manualKey && childOf(manualKey, 'ah')) return 'ah'
  return 'esp'
}

function manualAuthInfo(manualKey: XmlElement | null | undefined): { algorithm: string; key: string } {
  if (!manualKey) return { algorithm: 'none', key: '' }
  const container = manualProtocolOf(manualKey) === 'ah' ? childOf(manualKey, 'ah') : childOf(childOf(manualKey, 'esp'), 'authentication')
  const node = container?.children.find((child) => child.tag !== 'choice') ?? null
  if (!node || node.tag === 'none') return { algorithm: 'none', key: '' }
  return { algorithm: node.tag, key: readText(node, 'key') }
}

function manualEncryptionInfo(manualKey: XmlElement | null | undefined): { algorithm: string; key: string; salt: string } {
  const encryption = manualKey ? childOf(childOf(manualKey, 'esp'), 'encryption') : null
  return {
    algorithm: readText(encryption, 'algorithm') || 'aes-128-cbc',
    key: readText(encryption, 'key'),
    salt: readText(encryption, 'salt')
  }
}

function manualKeyMatches(value: string, sections: number | undefined): boolean {
  if (!sections) return false
  return new RegExp(`^([0-9a-fA-F]{8}-){${sections - 1}}[0-9a-fA-F]{8}$`).test(value)
}

export function validateManualKeyEditor(
  editor: IpsecEditor,
  isEnglish: boolean,
  tunnelInterfaces: string[],
  allInterfaceNames: string[]
): string | null {
  if (!editor.tunnelInterface.trim()) return isEnglish ? 'Select a tunnel interface for the Manual Key tunnel.' : '请为手动密钥隧道选择隧道接口。'
  if (tunnelInterfaces.length > 0 && !tunnelInterfaces.includes(editor.tunnelInterface.trim())) {
    return isEnglish ? 'Select a tunnel interface that exists on this device.' : '请选择设备上已存在的隧道接口。'
  }
  const peer = editor.manualPeer.trim()
  if (!peer) return isEnglish ? 'Enter the peer address.' : '请输入对端地址。'
  if (!isIpLiteral(peer)) return isEnglish ? 'Peer address must be a valid IPv4 or IPv6 address.' : '对端地址必须是有效的 IPv4 或 IPv6 地址。'
  if (!editor.manualLocalInterface.trim()) return isEnglish ? 'Select the local interface.' : '请选择本地接口。'
  if (allInterfaceNames.length > 0 && !allInterfaceNames.includes(editor.manualLocalInterface.trim())) {
    return isEnglish ? 'Select a local interface that exists on this device.' : '请选择设备上已存在的本地接口。'
  }
  if (editor.manualLocalIp.trim() && !validRoute(editor.manualLocalIp.trim())) {
    return isEnglish ? 'Local address must be a valid IPv4 or IPv6 address or subnet.' : '本地地址必须是有效的 IPv4 或 IPv6 地址或网段。'
  }
  const localSpi = editor.manualLocalSpi.trim()
  if (!/^[0-9a-fA-F]{8}$/.test(localSpi) || parseInt(localSpi, 16) < 0x1000 || parseInt(localSpi, 16) > 0x1fffffff) {
    return isEnglish ? 'Local SPI must be 8 hex digits between 00001000 and 1FFFFFFF.' : '本地 SPI 必须为 00001000–1FFFFFFF 之间的 8 位十六进制数。'
  }
  if (!/^[0-9a-fA-F]{8}$/.test(editor.manualRemoteSpi.trim())) {
    return isEnglish ? 'Remote SPI must be 8 hex digits.' : '远端 SPI 必须为 8 位十六进制数。'
  }
  const oldManual = childOf(editor.entry, 'manual-key')
  const oldProtocol = manualProtocolOf(oldManual)
  const oldAuth = manualAuthInfo(oldManual)
  const oldEncryption = manualEncryptionInfo(oldManual)
  const protocol = editor.manualProtocol
  const authAlgorithm = protocol === 'ah' && editor.manualAuthAlgorithm === 'none' ? 'sha256' : editor.manualAuthAlgorithm
  const allowedAuth = protocol === 'ah' ? MANUAL_AH_ALGORITHMS : MANUAL_AUTH_ALGORITHMS
  if (!(allowedAuth as readonly string[]).includes(authAlgorithm)) {
    return isEnglish ? 'Select a valid authentication algorithm for the selected protocol.' : '请选择与所选协议匹配的认证算法。'
  }
  const authKeyInput = editor.manualAuthKey.trim()
  const preservedAuthKey = oldProtocol === protocol && oldAuth.algorithm === authAlgorithm ? oldAuth.key : ''
  if (authAlgorithm !== 'none') {
    if (!authKeyInput && (editor.manualClearAuthKey || !preservedAuthKey)) return isEnglish ? 'Enter the authentication key or select an algorithm without authentication.' : '请输入认证密钥，或选择不启用认证的算法。'
    if (authKeyInput && !manualKeyMatches(authKeyInput, MANUAL_AUTH_SECTIONS[authAlgorithm])) {
      return isEnglish ? 'Authentication key must be hex groups of 8 characters separated by hyphens for the selected algorithm.' : '认证密钥需为所选算法对应长度的 8 位十六进制分组，以短横线分隔。'
    }
  }
  if (protocol === 'esp') {
    const encryptionAlgorithm = editor.manualEncryptionAlgorithm
    if (!(MANUAL_ENCRYPTION_ALGORITHMS as readonly string[]).includes(encryptionAlgorithm)) {
      return isEnglish ? 'Select a valid encryption algorithm.' : '请选择有效的加密算法。'
    }
    const encryptionKeyInput = editor.manualEncryptionKey.trim()
    const preservedEncryptionKey = oldEncryption.algorithm === encryptionAlgorithm ? oldEncryption.key : ''
    if (encryptionAlgorithm !== 'null') {
      if (!encryptionKeyInput && (editor.manualClearEncryptionKey || !preservedEncryptionKey)) return isEnglish ? 'Enter the encryption key or select the null encryption algorithm.' : '请输入加密密钥，或选择 null 加密算法。'
      if (encryptionKeyInput && !manualKeyMatches(encryptionKeyInput, MANUAL_ENCRYPTION_SECTIONS[encryptionAlgorithm])) {
        return isEnglish ? 'Encryption key must be hex groups of 8 characters separated by hyphens for the selected algorithm.' : '加密密钥需为所选算法对应长度的 8 位十六进制分组，以短横线分隔。'
      }
    }
    if (editor.manualSalt.trim() && !/^[0-9a-fA-F]{8}$/.test(editor.manualSalt.trim())) {
      return isEnglish ? 'Encryption salt must be 8 hex digits.' : '加密盐值必须为 8 位十六进制数。'
    }
  }
  return null
}

export function applyEditor(editor: IpsecEditor): XmlElement {
  const entry = editor.isNew
    ? editor.entry
      ? cloneElement(editor.entry)
      : emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setBool(entry, 'disabled', editor.disabled)
  setText(entry, 'comment', editor.comment.trim())
  if (editor.choice === 'manual-key') {
    const oldManual = childOf(entry, 'manual-key')
    const oldProtocol = manualProtocolOf(oldManual)
    const oldAuth = manualAuthInfo(oldManual)
    const oldEncryption = manualEncryptionInfo(oldManual)
    removeChildren(entry, 'auto-key')
    removeChildren(entry, 'global-protect-satellite')
    removeChildren(entry, 'manual-key')
    setText(entry, 'tunnel-interface', editor.tunnelInterface.trim())
    const manual = emptyElement('manual-key')
    const peer = emptyElement('peer-address')
    setText(peer, 'ip', editor.manualPeer.trim())
    manual.children.push(peer)
    const local = emptyElement('local-address')
    setText(local, 'interface', editor.manualLocalInterface.trim())
    if (editor.manualLocalIp.trim()) {
      const address = emptyElement(editor.manualLocalAddressType === 'floating-ip' ? 'floating-ip' : 'ip')
      address.text = editor.manualLocalIp.trim()
      local.children.push(address)
    }
    manual.children.push(local)
    setText(manual, 'local-spi', editor.manualLocalSpi.trim())
    setText(manual, 'remote-spi', editor.manualRemoteSpi.trim())
    setBool(manual, 'nat-traversal', editor.manualNatTraversal)
    const authAlgorithm = editor.manualProtocol === 'ah' && editor.manualAuthAlgorithm === 'none' ? 'sha256' : editor.manualAuthAlgorithm
    const authKey = editor.manualAuthKey.trim() || (!editor.manualClearAuthKey && oldProtocol === editor.manualProtocol && oldAuth.algorithm === authAlgorithm ? oldAuth.key : '')
    if (editor.manualProtocol === 'esp') {
      const esp = emptyElement('esp')
      const authentication = emptyElement('authentication')
      if (authAlgorithm === 'none') {
        authentication.children.push(emptyElement('none'))
      } else {
        const node = emptyElement(authAlgorithm)
        setText(node, 'key', authKey)
        authentication.children.push(node)
      }
      esp.children.push(authentication)
      const encryption = emptyElement('encryption')
      setText(encryption, 'algorithm', editor.manualEncryptionAlgorithm)
      if (editor.manualEncryptionAlgorithm !== 'null') {
        const encryptionKey = editor.manualEncryptionKey.trim() || (!editor.manualClearEncryptionKey && oldEncryption.algorithm === editor.manualEncryptionAlgorithm ? oldEncryption.key : '')
        setText(encryption, 'key', encryptionKey)
        const salt = editor.manualSalt.trim() || (!editor.manualClearEncryptionKey && oldEncryption.algorithm === editor.manualEncryptionAlgorithm ? oldEncryption.salt : '')
        if (salt) setText(encryption, 'salt', salt)
      }
      esp.children.push(encryption)
      manual.children.push(esp)
    } else {
      const ah = emptyElement('ah')
      const node = emptyElement(authAlgorithm)
      setText(node, 'key', authKey)
      ah.children.push(node)
      manual.children.push(ah)
    }
    entry.children.push(manual)
    return entry
  }
  if (editor.choice === 'global-protect-satellite') {
    removeChildren(entry, 'auto-key')
    removeChildren(entry, 'manual-key')
    setText(entry, 'tunnel-interface', editor.tunnelInterface.trim())
    const satellite = cloneElement(childOf(entry, 'global-protect-satellite') ?? emptyElement('global-protect-satellite'))
    setText(satellite, 'portal-address', editor.satellitePortal.trim())
    if (editor.satellitePortal.trim() && isIpLiteral(editor.satellitePortal.trim())) removeChildren(satellite, 'ipv6-preferred')
    else setBool(satellite, 'ipv6-preferred', editor.gpIpv6Preferred)
    const local = cloneElement(childOf(satellite, 'local-address') ?? emptyElement('local-address'))
    setText(local, 'interface', editor.gpLocalInterface.trim())
    removeChildren(local, 'ip')
    removeChildren(local, 'floating-ip')
    const addressChoice = emptyElement(editor.gpLocalAddressType === 'floating-ip' ? 'floating-ip' : 'ip')
    if (editor.gpLocalIpv6.trim()) setText(addressChoice, 'ipv6', editor.gpLocalIpv6.trim())
    if (editor.gpLocalIpv4.trim()) setText(addressChoice, 'ipv4', editor.gpLocalIpv4.trim())
    local.children.push(addressChoice)
    removeChildren(satellite, 'local-address')
    satellite.children.push(local)
    removeChildren(satellite, 'publish-routes')
    const routes = editor.gpPublishRoutes.map((item) => item.trim()).filter(Boolean)
    if (routes.length > 0) {
      const node = emptyElement('publish-routes')
      for (const route of routes) {
        const member = emptyElement('member')
        member.text = route
        node.children.push(member)
      }
      satellite.children.push(node)
    }
    const connected = cloneElement(childOf(satellite, 'publish-connected-routes') ?? emptyElement('publish-connected-routes'))
    setBool(connected, 'enable', editor.gpPublishConnectedRoutes)
    removeChildren(satellite, 'publish-connected-routes')
    satellite.children.push(connected)
    if (editor.gpLocalCertificate.trim() || editor.gpCertificateProfile.trim()) {
      const externalCa = cloneElement(childOf(satellite, 'external-ca') ?? emptyElement('external-ca'))
      setText(externalCa, 'local-certificate', editor.gpLocalCertificate.trim())
      setText(externalCa, 'certificate-profile', editor.gpCertificateProfile.trim())
      removeChildren(satellite, 'external-ca')
      satellite.children.push(externalCa)
    } else {
      removeChildren(satellite, 'external-ca')
    }
    removeChildren(entry, 'global-protect-satellite')
    entry.children.push(satellite)
    return entry
  }
  removeChildren(entry, 'manual-key')
  removeChildren(entry, 'global-protect-satellite')
  setText(entry, 'ipsec-mode', editor.ipsecMode)
  setBool(entry, 'ipv6', editor.ipv6)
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
  const { offline, language, notify, confirm, snapshot } = useApp()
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
        const allIfSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }
        ]
        const certificateSteps: PathStep[] = [{ key: 'shared' }, { key: 'certificate' }]
        const certificateProfileSteps: PathStep[] = [{ key: 'shared' }, { key: 'certificate-profile' }]
        setTunnelInterfaces(entryNames(parseConfigResponse(tunnelIfResult.raw, ifSteps)))
        setIkeGateways(entryNames(parseConfigResponse(ikeResult.raw, ikeSteps)))
        const cryptoNames = entryNames(parseConfigResponse(cryptoResult.raw, cryptoSteps))
        setCryptoProfiles([...new Set(['default', ...cryptoNames])])
        setMonitorProfiles(entryNames(parseConfigResponse(monitorResult.raw, monitorSteps)))
        const allIfTree = parseConfigResponse(allIfResult.raw, allIfSteps)
        setInterfaceInfo(collectInterfaceInfo(allIfTree ?? emptyElement('interface')))
        setCertificates(entryNames(parseConfigResponse(certResult.raw, certificateSteps)))
        setCertificateProfiles(entryNames(parseConfigResponse(certProfileResult.raw, certificateProfileSteps)))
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

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const data = readEditor(entry)
      return [entry.attributes.name ?? '', data.tunnelInterface, data.ikeGateway, data.cryptoProfile, data.manualPeer, data.satellitePortal, data.monitorDestination].join(' ').toLowerCase().includes(needle)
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
    setEditor({ isNew: true, originalName: '', name, ...readEditor(entry), entry: cloneElement(entry) })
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
    if (editor.choice === 'manual-key') {
      const manualError = validateManualKeyEditor(editor, isEnglish, tunnelInterfaces, allInterfaceNames)
      if (manualError) {
        setFormError(manualError)
        return
      }
      await saveEntry()
      return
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
      await saveEntry()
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
    await saveEntry()
  }

  const saveEntry = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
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

  const choiceLabel = (choice: IpsecChoice): string =>
    choice === 'manual-key'
      ? (isEnglish ? 'Manual Key' : '手动密钥')
      : choice === 'global-protect-satellite'
        ? (isEnglish ? 'GlobalProtect Satellite' : 'GlobalProtect 卫星')
        : (isEnglish ? 'Auto Key' : '自动密钥')

  const modeLabel = (entry: XmlElement): string => {
    const data = readEditor(entry)
    const mode = data.ipsecMode === 'transport'
      ? (isEnglish ? 'Transport' : '传输模式')
      : (isEnglish ? 'Tunnel' : '隧道模式')
    return `${mode} · ${choiceLabel(data.choice)}`
  }

  return (
    <div className="page ipsec-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > IPSec Tunnels' : '网络 > IPSec 隧道'}
        title={isEnglish ? 'IPSec Tunnels' : 'IPSec 隧道'}
        description={isEnglish ? 'Configure Auto Key IPSec tunnels and GlobalProtect Satellite settings. Manual Key branches are preserved unchanged until full manual-key editing is available.' : '配置自动密钥 IPSec 隧道与 GlobalProtect 卫星设置；手动密钥分支在完整编辑能力提供前会原样保留。'}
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
                  <th>{isEnglish ? 'Gateway / Peer' : '网关 / 对端'}</th>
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
                          {data.choice === 'manual-key' ? (
                            <>
                              <span>{data.manualPeer || '—'}</span>
                              <small>{isEnglish ? 'Manual Key' : '手动密钥'}</small>
                            </>
                          ) : data.choice === 'global-protect-satellite' ? (
                            <>
                              <span>{data.satellitePortal || '—'}</span>
                              <small>{isEnglish ? 'GlobalProtect Satellite' : 'GlobalProtect 卫星'}</small>
                            </>
                          ) : (
                            <>
                              <span>{data.ikeGateway || '—'}</span>
                              <small>{data.cryptoProfile}</small>
                            </>
                          )}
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
              {editor.choice === 'auto-key' ? (
                <div className="ipsec-mode-grid" role="radiogroup" aria-label={isEnglish ? 'IPSec mode' : 'IPSec 模式'}>
                  {MODE_OPTIONS.filter((option) => option.id !== 'transport' || transportModeSupported || editor.ipsecMode === 'transport').map((option) => (
                    <button key={option.id} type="button" role="radio" aria-checked={editor.ipsecMode === option.id} disabled={option.id === 'transport' && !transportModeSupported} className={`ipsec-mode-card ${editor.ipsecMode === option.id ? 'is-selected' : ''}`} onClick={() => updateEditor({ ipsecMode: option.id })}>
                      <span className="ipsec-radio" aria-hidden="true" />
                      <span><strong>{isEnglish ? option.labelEn : option.label}</strong><small>{isEnglish ? option.hintEn : option.hint}</small></span>
                    </button>
                  ))}
                </div>
              ) : null}
              {editor.choice === 'auto-key' && editor.ipsecMode === 'transport' && !transportModeSupported ? (
                <Notice tone="info">
                  {isEnglish
                    ? 'IPSec transport mode requires PAN-OS 11.0 or later. Existing transport-mode configuration is preserved and is not editable on this release.'
                    : 'IPSec 传输模式需要 PAN-OS 11.0 或更高版本；当前版本会保留已有传输模式配置但不可修改。'}
                </Notice>
              ) : null}
            </section>

            {editor.choice === 'manual-key' ? (
              <section className="ipsec-section">
                <div className="ipsec-section-head">
                  <div>
                    <h3>{isEnglish ? 'Manual Key' : '手动密钥'}</h3>
                    <p>{isEnglish ? 'Configure the manual key endpoints, SPIs, protocol and ESP/AH algorithms. Existing encrypted keys are kept when the key fields are left blank and the algorithm is unchanged.' : '配置手动密钥的端点、SPI、协议与 ESP/AH 算法。算法未变化且密钥输入留空时，已有加密密钥会原样保留。'}</p>
                  </div>
                </div>
                <div className="ipsec-endpoint-grid">
                  <Field label={isEnglish ? 'Tunnel Interface' : '隧道接口'} required hint={isEnglish ? `${tunnelInterfaces.length} tunnel interface(s) available.` : `共 ${tunnelInterfaces.length} 个隧道接口可用。`}>
                    <SelectInput value={editor.tunnelInterface} aria-label={isEnglish ? 'Manual key tunnel interface' : '手动密钥隧道接口'} onChange={(event) => updateEditor({ tunnelInterface: event.target.value })}>
                      <option value="">{isEnglish ? 'Select a tunnel interface...' : '请选择隧道接口...'}</option>
                      {tunnelOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                    </SelectInput>
                  </Field>
                  <Field label={isEnglish ? 'Peer Address' : '对端地址'} required hint={isEnglish ? 'IPv4 or IPv6 address of the remote endpoint.' : '远端端点的 IPv4 或 IPv6 地址。'}>
                    <TextInput value={editor.manualPeer} spellCheck={false} placeholder="192.0.2.2" aria-label={isEnglish ? 'Manual key peer address' : '手动密钥对端地址'} onChange={(event) => updateEditor({ manualPeer: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Local Interface' : '本地接口'} required hint={isEnglish ? 'Interface used to reach the peer.' : '用于连接对端的接口。'}>
                    <SelectInput value={editor.manualLocalInterface} aria-label={isEnglish ? 'Manual key local interface' : '手动密钥本地接口'} onChange={(event) => updateEditor({ manualLocalInterface: event.target.value })}>
                      <option value="">{isEnglish ? 'Select a local interface...' : '请选择本地接口...'}</option>
                      {allInterfaceNames.map((name) => <option key={name} value={name}>{name}</option>)}
                    </SelectInput>
                  </Field>
                  <Field label={isEnglish ? 'Local Address Type' : '本地地址类型'} hint={isEnglish ? 'Floating IP is for HA active-active deployments.' : '浮动 IP 用于 HA 双主部署。'}>
                    <SelectInput value={editor.manualLocalAddressType} aria-label={isEnglish ? 'Manual key local address type' : '手动密钥本地地址类型'} onChange={(event) => updateEditor({ manualLocalAddressType: event.target.value === 'floating-ip' ? 'floating-ip' : 'ip', manualLocalIp: '' })}>
                      <option value="ip">{isEnglish ? 'Local IP' : '本地 IP'}</option>
                      <option value="floating-ip">{isEnglish ? 'Floating IP' : '浮动 IP'}</option>
                    </SelectInput>
                  </Field>
                  <Field label={isEnglish ? 'Local Address' : '本地地址'} hint={isEnglish ? 'Optional exact local address with prefix, for example 198.51.100.1/24.' : '可选：带前缀的精确本地地址，例如 198.51.100.1/24。'}>
                    <TextInput value={editor.manualLocalIp} spellCheck={false} aria-label={isEnglish ? 'Manual key local address' : '手动密钥本地地址'} onChange={(event) => updateEditor({ manualLocalIp: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Local SPI' : '本地 SPI'} required hint={isEnglish ? '8 hex digits, 00001000–1FFFFFFF.' : '8 位十六进制数，范围 00001000–1FFFFFFF。'}>
                    <TextInput value={editor.manualLocalSpi} spellCheck={false} placeholder="00001000" aria-label={isEnglish ? 'Manual key local SPI' : '手动密钥本地 SPI'} onChange={(event) => updateEditor({ manualLocalSpi: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Remote SPI' : '远端 SPI'} required hint={isEnglish ? '8 hex digits.' : '8 位十六进制数。'}>
                    <TextInput value={editor.manualRemoteSpi} spellCheck={false} placeholder="00001001" aria-label={isEnglish ? 'Manual key remote SPI' : '手动密钥远端 SPI'} onChange={(event) => updateEditor({ manualRemoteSpi: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Protocol' : '协议'}>
                    <SelectInput value={editor.manualProtocol} aria-label={isEnglish ? 'Manual key protocol' : '手动密钥协议'} onChange={(event) => {
                      const protocol = event.target.value === 'ah' ? 'ah' : 'esp'
                      updateEditor({ manualProtocol: protocol, ...(protocol === 'ah' && editor.manualAuthAlgorithm === 'none' ? { manualAuthAlgorithm: 'sha256', manualAuthKey: '', manualAuthKeySet: false } : {}) })
                    }}>
                      <option value="esp">ESP</option>
                      <option value="ah">AH</option>
                    </SelectInput>
                  </Field>
                </div>
                <div className="ipsec-option-row">
                  <Checkbox checked={editor.manualNatTraversal} label={isEnglish ? 'NAT Traversal' : 'NAT 穿越'} onChange={(event) => updateEditor({ manualNatTraversal: event.target.checked })} />
                </div>
                <div className="ipsec-endpoint-grid">
                  <Field label={isEnglish ? 'Authentication Algorithm' : '认证算法'}>
                    <SelectInput value={editor.manualAuthAlgorithm} aria-label={isEnglish ? 'Manual key authentication algorithm' : '手动密钥认证算法'} onChange={(event) => updateEditor({ manualAuthAlgorithm: event.target.value, manualAuthKey: '', manualAuthKeySet: false })}>
                      {(editor.manualProtocol === 'ah' ? MANUAL_AH_ALGORITHMS : MANUAL_AUTH_ALGORITHMS).map((algorithm) => <option key={algorithm} value={algorithm}>{algorithm}</option>)}
                    </SelectInput>
                  </Field>
                  <Field label={isEnglish ? 'Authentication Key' : '认证密钥'} hint={isEnglish ? 'Hex groups of 8 characters separated by hyphens.' : '以短横线分隔的 8 位十六进制分组。'}>
                    <TextInput type="password" value={editor.manualAuthKey} spellCheck={false} autoComplete="off" placeholder={editor.manualAuthKeySet ? (isEnglish ? 'Set (encrypted); leave blank to keep' : '已设置（加密）；留空保持不变') : 'xxxxxxxx-xxxxxxxx-...'} aria-label={isEnglish ? 'Manual key authentication key' : '手动密钥认证密钥'} onChange={(event) => updateEditor({ manualAuthKey: event.target.value })} />
                  </Field>
                  <Field label="">
                    <Checkbox checked={editor.manualClearAuthKey} disabled={!editor.manualAuthKeySet} label={isEnglish ? 'Clear Authentication Key' : '清除认证密钥'} onChange={(event) => updateEditor({ manualClearAuthKey: event.target.checked })} />
                  </Field>
                  {editor.manualProtocol === 'esp' ? (
                    <>
                      <Field label={isEnglish ? 'Encryption Algorithm' : '加密算法'}>
                        <SelectInput value={editor.manualEncryptionAlgorithm} aria-label={isEnglish ? 'Manual key encryption algorithm' : '手动密钥加密算法'} onChange={(event) => updateEditor({ manualEncryptionAlgorithm: event.target.value, manualEncryptionKey: '', manualEncryptionKeySet: false, manualSalt: '' })}>
                          {MANUAL_ENCRYPTION_ALGORITHMS.map((algorithm) => <option key={algorithm} value={algorithm}>{algorithm}</option>)}
                        </SelectInput>
                      </Field>
                      <Field label={isEnglish ? 'Encryption Key' : '加密密钥'} hint={isEnglish ? 'Hex groups of 8 characters separated by hyphens.' : '以短横线分隔的 8 位十六进制分组。'}>
                        <TextInput type="password" value={editor.manualEncryptionKey} spellCheck={false} autoComplete="off" placeholder={editor.manualEncryptionKeySet ? (isEnglish ? 'Set (encrypted); leave blank to keep' : '已设置（加密）；留空保持不变') : 'xxxxxxxx-xxxxxxxx-...'} aria-label={isEnglish ? 'Manual key encryption key' : '手动密钥加密密钥'} onChange={(event) => updateEditor({ manualEncryptionKey: event.target.value })} />
                      </Field>
                      <Field label="">
                        <Checkbox checked={editor.manualClearEncryptionKey} disabled={!editor.manualEncryptionKeySet} label={isEnglish ? 'Clear Encryption Key' : '清除加密密钥'} onChange={(event) => updateEditor({ manualClearEncryptionKey: event.target.checked })} />
                      </Field>
                      <Field label={isEnglish ? 'Encryption Salt' : '加密盐值'} hint={isEnglish ? 'Optional 8 hex digits for AES-GCM.' : '可选：AES-GCM 使用的 8 位十六进制数。'}>
                        <TextInput value={editor.manualSalt} spellCheck={false} aria-label={isEnglish ? 'Manual key encryption salt' : '手动密钥加密盐值'} onChange={(event) => updateEditor({ manualSalt: event.target.value })} />
                      </Field>
                    </>
                  ) : null}
                </div>
              </section>
            ) : null}

            {editor.choice === 'global-protect-satellite' ? (
              <>
                <section className="ipsec-section">
                  <div className="ipsec-section-head">
                    <div>
                      <h3>{isEnglish ? 'GlobalProtect Satellite' : 'GlobalProtect 卫星'}</h3>
                      <p>{isEnglish ? 'Specify the portal address, local interface and optional local addresses, or publish routes and external CA settings under Advanced below.' : '填写门户地址、本地接口与可选本地地址；路由发布与外置 CA 设置在下方。'}</p>
                    </div>
                  </div>
                  <div className="ipsec-endpoint-grid">
                    <Field label={isEnglish ? 'Tunnel Interface' : '隧道接口'} required hint={isEnglish ? `${tunnelInterfaces.length} tunnel interface(s) available.` : `共 ${tunnelInterfaces.length} 个隧道接口可用。`}>
                      <SelectInput value={editor.tunnelInterface} aria-label={isEnglish ? 'Tunnel interface' : '隧道接口'} onChange={(event) => updateEditor({ tunnelInterface: event.target.value })}>
                        <option value="">{isEnglish ? 'Select a tunnel interface...' : '请选择隧道接口...'}</option>
                        {tunnelOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                      </SelectInput>
                    </Field>
                    <Field label={isEnglish ? 'Portal Address' : '门户地址'} required hint={isEnglish ? 'FQDN or IP address of the GlobalProtect portal.' : 'GlobalProtect 门户的 FQDN 或 IP 地址。'}>
                      <TextInput value={editor.satellitePortal} spellCheck={false} placeholder="portal.example.com" aria-label={isEnglish ? 'Portal address' : '门户地址'} onChange={(event) => updateEditor({ satellitePortal: event.target.value })} />
                    </Field>
                    <Field label={isEnglish ? 'Local Interface' : '本地接口'} required hint={isEnglish ? 'Interface used to communicate with the portal.' : '用于与门户通信的接口。'}>
                      <SelectInput
                        value={editor.gpLocalInterface}
                        aria-label={isEnglish ? 'Local interface' : '本地接口'}
                        onChange={(event) => updateEditor({ gpLocalInterface: event.target.value, gpLocalIpv4: '', gpLocalIpv6: '' })}
                      >
                        <option value="">{isEnglish ? 'Select a local interface...' : '请选择本地接口...'}</option>
                        {allInterfaceNames.map((name) => <option key={name} value={name}>{name}</option>)}
                      </SelectInput>
                    </Field>
                    <Field label={isEnglish ? 'IP Type' : 'IP 类型'} hint={isEnglish ? 'Floating IP is for HA active-active deployments.' : '浮动 IP 用于 HA 双主部署。'}>
                      <SelectInput value={editor.gpLocalAddressType} aria-label={isEnglish ? 'Local address type' : '本地地址类型'} onChange={(event) => updateEditor({ gpLocalAddressType: event.target.value === 'floating-ip' ? 'floating-ip' : 'ip' })}>
                        <option value="ip">{isEnglish ? 'Local IP' : '本地 IP'}</option>
                        <option value="floating-ip">{isEnglish ? 'Floating IP' : '浮动 IP'}</option>
                      </SelectInput>
                    </Field>
                    <Field label={isEnglish ? 'IPv4 Address' : 'IPv4 地址'} hint={isEnglish ? 'Optional exact address with prefix configured on the selected interface.' : '可选：所选接口上配置的带前缀精确地址。'}>
                      <SelectInput value={editor.gpLocalIpv4} aria-label={isEnglish ? 'Local IPv4 address' : '本地 IPv4 地址'} onChange={(event) => updateEditor({ gpLocalIpv4: event.target.value })}>
                        <option value="">{isEnglish ? 'None' : '无'}</option>
                        {gpIpv4Options.map((name) => <option key={name} value={name}>{name}</option>)}
                      </SelectInput>
                    </Field>
                    <Field label={isEnglish ? 'IPv6 Address' : 'IPv6 地址'} hint={isEnglish ? 'Optional exact address with prefix configured on the selected interface.' : '可选：所选接口上配置的带前缀精确地址。'}>
                      <SelectInput value={editor.gpLocalIpv6} aria-label={isEnglish ? 'Local IPv6 address' : '本地 IPv6 地址'} onChange={(event) => updateEditor({ gpLocalIpv6: event.target.value })}>
                        <option value="">{isEnglish ? 'None' : '无'}</option>
                        {gpIpv6Options.map((name) => <option key={name} value={name}>{name}</option>)}
                      </SelectInput>
                    </Field>
                  </div>
                  {!gpPortalIsIp ? (
                    <Checkbox checked={editor.gpIpv6Preferred} label={isEnglish ? 'Prefer IPv6 for portal registration' : '注册门户时优先使用 IPv6'} onChange={(event) => updateEditor({ gpIpv6Preferred: event.target.checked })} />
                  ) : null}
                </section>
                <section className="ipsec-section">
                  <div className="ipsec-section-head">
                    <div>
                      <h3>{isEnglish ? 'Route Publication and External CA' : '路由发布与外置 CA'}</h3>
                      <p>{isEnglish ? 'Publish routes to GlobalProtect gateways and optionally authenticate with an external certificate authority.' : '向 GlobalProtect 网关发布路由，并可使用外置证书颁发机构进行认证。'}</p>
                    </div>
                  </div>
                  <Checkbox checked={editor.gpPublishConnectedRoutes} label={isEnglish ? 'Publish all static and connected routes' : '发布所有静态与直连路由'} onChange={(event) => updateEditor({ gpPublishConnectedRoutes: event.target.checked })} />
                  <Field label={isEnglish ? 'Routes Published to GlobalProtect Gateways' : '发布到 GlobalProtect 网关的路由'} hint={isEnglish ? 'Optional IP addresses or subnets to publish.' : '可选：要发布的 IP 地址或子网。'}>
                    <MultiSelect
                      value={editor.gpPublishRoutes}
                      onChange={(gpPublishRoutes) => updateEditor({ gpPublishRoutes })}
                      options={[]}
                      allowCustom
                      exclusiveAny={false}
                      placeholder={isEnglish ? 'Enter route then Enter...' : '输入路由后回车...'}
                    />
                  </Field>
                  <div className="ipsec-endpoint-grid">
                    <Field label={isEnglish ? 'External CA Local Certificate' : '外置 CA 本地证书'} hint={isEnglish ? 'Optional client certificate used with the external CA.' : '可选：与外置 CA 配合使用的客户端证书。'}>
                      <SelectInput value={editor.gpLocalCertificate} aria-label={isEnglish ? 'External CA local certificate' : '外置 CA 本地证书'} onChange={(event) => updateEditor({ gpLocalCertificate: event.target.value })}>
                        <option value="">{isEnglish ? 'None' : '无'}</option>
                        {certificateOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                      </SelectInput>
                    </Field>
                    <Field label={isEnglish ? 'External CA Certificate Profile' : '外置 CA 证书配置文件'} hint={isEnglish ? 'Optional certificate profile for authenticating gateway certificates.' : '可选：用于验证网关证书的证书配置文件。'}>
                      <SelectInput value={editor.gpCertificateProfile} aria-label={isEnglish ? 'External CA certificate profile' : '外置 CA 证书配置文件'} onChange={(event) => updateEditor({ gpCertificateProfile: event.target.value })}>
                        <option value="">{isEnglish ? 'None' : '无'}</option>
                        {certificateProfileOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                      </SelectInput>
                    </Field>
                  </div>
                </section>
              </>
            ) : null}

            {editor.choice === 'auto-key' ? (
              <>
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
              </>
            ) : null}

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="ipsec-editor-note">
              {editor.choice === 'auto-key'
                ? isEnglish
                  ? 'Tunnel interfaces, IKE gateways, crypto profiles and monitor profiles are read from the candidate configuration; proxy-id and other advanced fields on existing tunnels are preserved.'
                  : '隧道接口、IKE 网关、加密配置文件与监控配置文件均从候选配置读取；编辑已有隧道时，proxy-id 等高级字段会原样保留。'
                : editor.choice === 'manual-key'
                  ? isEnglish
                    ? 'Manual Key endpoints, SPIs, algorithms and keys are saved; unchanged encrypted keys are preserved when their input is left blank.'
                    : '保存时会写入手动密钥端点、SPI、算法与密钥；算法未变化且输入留空时，已有加密密钥会原样保留。'
                  : isEnglish
                    ? 'GlobalProtect Satellite fields are saved to the tunnel; manual and auto-key branches are not created.'
                    : 'GlobalProtect 卫星字段会写入隧道；不会额外生成手动或自动密钥分支。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
