import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  KeyRound,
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
import './IkeGatewaysPage.css'

const DEVICE_NAME = 'localhost.localdomain'
type PeerType = 'ip' | 'fqdn' | 'dynamic'
export type IdType = 'ipaddr' | 'fqdn' | 'ufqdn'
type AuthMode = 'psk' | 'certificate'
type ProtocolVersion = 'ikev1' | 'ikev2' | 'ikev2-preferred'
type ExchangeMode = 'auto' | 'main' | 'aggressive'

export interface IkeGwEditor {
  isNew: boolean
  originalName: string
  name: string
  disabled: boolean
  comment: string
  ipv6: boolean
  peerType: PeerType
  peerIp: string
  peerFqdn: string
  localInterface: string
  localIp: string
  usePeerId: boolean
  peerIdType: IdType
  peerIdValue: string
  peerIdMatching: 'exact' | 'wildcard'
  useLocalId: boolean
  localIdType: IdType
  localIdValue: string
  authMode: AuthMode
  psk: string
  hasExistingPsk: boolean
  certLocal: string
  certProfile: string
  version: ProtocolVersion
  cryptoProfile: string
  exchangeMode: ExchangeMode
  natTraversal: boolean
  natKeepAlive: string
  udpChecksum: boolean
  passiveMode: boolean
  fragmentation: boolean
  dpdEnabled: boolean
  dpdInterval: string
  dpdRetry: string
  entry: XmlElement | null
}

const PEER_TYPES: Array<{ id: PeerType; label: string; labelEn: string; hint: string; hintEn: string }> = [
  { id: 'ip', label: '静态 IP', labelEn: 'Static IP', hint: '对端网关使用固定 IP 地址。', hintEn: 'Peer gateway has a static IP address.' },
  { id: 'fqdn', label: '动态 FQDN', labelEn: 'Dynamic FQDN', hint: '通过域名解析对端地址，适合动态公网 IP。', hintEn: 'Resolve peer address by domain name.' },
  { id: 'dynamic', label: '动态（对端拨入）', labelEn: 'Dynamic (Peer Dials In)', hint: '对端主动发起连接，不指定固定地址。', hintEn: 'Peer initiates the connection without a fixed address.' }
]

const ID_TYPE_OPTIONS: Array<{ value: IdType; label: string; labelEn: string }> = [
  { value: 'ipaddr', label: 'IP 地址', labelEn: 'IP Address' },
  { value: 'fqdn', label: 'FQDN', labelEn: 'FQDN' },
  { value: 'ufqdn', label: 'User FQDN（邮箱）', labelEn: 'User FQDN (Email)' }
]

const VERSION_OPTIONS: Array<{ value: ProtocolVersion; label: string; labelEn: string }> = [
  { value: 'ikev2-preferred', label: 'IKEv2 preferred（优先 IKEv2）', labelEn: 'IKEv2 preferred' },
  { value: 'ikev2', label: '仅 IKEv2', labelEn: 'IKEv2 only' },
  { value: 'ikev1', label: '仅 IKEv1', labelEn: 'IKEv1 only' }
]

const EXCHANGE_OPTIONS: Array<{ value: ExchangeMode; label: string; labelEn: string }> = [
  { value: 'auto', label: '自动', labelEn: 'Auto' },
  { value: 'main', label: 'Main 模式', labelEn: 'Main' },
  { value: 'aggressive', label: 'Aggressive 模式', labelEn: 'Aggressive' }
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

function collectInterfaceNames(node: XmlElement | null): string[] {
  if (!node) return []
  const names = new Set<string>()
  for (const container of node.children) {
    if (['ethernet', 'aggregate-ethernet', 'wireless'].includes(container.tag)) {
      for (const child of container.children) {
        if (child.tag === 'entry' && child.attributes.name) names.add(child.attributes.name)
      }
    } else if (['loopback', 'vlan', 'tunnel'].includes(container.tag)) {
      const units = childOf(container, 'units')
      for (const child of units?.children ?? []) {
        if (child.tag === 'entry' && child.attributes.name) names.add(child.attributes.name)
      }
    }
  }
  return [...names].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
}

export function readEditor(entry: XmlElement): Omit<IkeGwEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  const peerNode = childOf(entry, 'peer-address')
  let peerType: PeerType = 'ip'
  let peerIp = ''
  let peerFqdn = ''
  if (peerNode) {
    if (childOf(peerNode, 'fqdn')) {
      peerType = 'fqdn'
      peerFqdn = readText(peerNode, 'fqdn')
    } else if (childOf(peerNode, 'dynamic')) {
      peerType = 'dynamic'
    } else {
      peerType = 'ip'
      peerIp = readText(peerNode, 'ip')
    }
  }
  const localNode = childOf(entry, 'local-address')
  const peerIdNode = childOf(entry, 'peer-id')
  const localIdNode = childOf(entry, 'local-id')
  const authNode = childOf(entry, 'authentication')
  const pskNode = authNode ? childOf(authNode, 'pre-shared-key') : null
  const certNode = authNode ? childOf(authNode, 'certificate') : null
  const authMode: AuthMode = pskNode || !certNode ? 'psk' : 'certificate'
  const protocol = childOf(entry, 'protocol')
  const versionValue = readText(protocol, 'version')
  const version: ProtocolVersion = versionValue === 'ikev2' || versionValue === 'ikev2-preferred' ? versionValue : 'ikev1'
  const ikev1 = protocol ? childOf(protocol, 'ikev1') : null
  const ikev2 = protocol ? childOf(protocol, 'ikev2') : null
  const activeBranch = version === 'ikev2' ? ikev2 : ikev1 ?? ikev2
  const activeDpd = activeBranch ? childOf(activeBranch, 'dpd') : null
  const common = childOf(entry, 'protocol-common')
  const nat = common ? childOf(common, 'nat-traversal') : null
  return {
    disabled: readBool(entry, 'disabled'),
    comment: readText(entry, 'comment'),
    ipv6: readBool(entry, 'ipv6'),
    peerType,
    peerIp,
    peerFqdn,
    localInterface: readText(localNode, 'interface'),
    localIp: readText(localNode, 'ip'),
    usePeerId: Boolean(peerIdNode),
    peerIdType: (readText(peerIdNode, 'type') === 'fqdn' || readText(peerIdNode, 'type') === 'ufqdn' ? readText(peerIdNode, 'type') : 'ipaddr') as IdType,
    peerIdValue: readText(peerIdNode, 'id'),
    peerIdMatching: readText(peerIdNode, 'matching') === 'wildcard' ? 'wildcard' : 'exact',
    useLocalId: Boolean(localIdNode),
    localIdType: (readText(localIdNode, 'type') === 'fqdn' || readText(localIdNode, 'type') === 'ufqdn' ? readText(localIdNode, 'type') : 'ipaddr') as IdType,
    localIdValue: readText(localIdNode, 'id'),
    authMode,
    psk: '',
    hasExistingPsk: Boolean(readText(pskNode, 'key')),
    certLocal: readText(certNode ? childOf(certNode, 'local-certificate') : null, 'name'),
    certProfile: readText(certNode, 'certificate-profile'),
    version,
    cryptoProfile: (activeBranch ? readText(activeBranch, 'ike-crypto-profile') : '') || 'default',
    exchangeMode: (readText(ikev1, 'exchange-mode') === 'main' || readText(ikev1, 'exchange-mode') === 'aggressive' ? readText(ikev1, 'exchange-mode') : 'auto') as ExchangeMode,
    natTraversal: nat ? readBool(nat, 'enable', true) : false,
    natKeepAlive: readText(nat, 'keep-alive-interval') || '20',
    udpChecksum: nat ? readBool(nat, 'udp-checksum-enable') : false,
    passiveMode: readBool(common, 'passive-mode'),
    fragmentation: readBool(common ? childOf(common, 'fragmentation') : null, 'enable'),
    dpdEnabled: activeDpd ? readBool(activeDpd, 'enable', true) : true,
    dpdInterval: readText(activeDpd, 'interval') || '5',
    dpdRetry: readText(activeDpd, 'retry') || '5'
  }
}

export function defaultEditor(): Omit<IkeGwEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  return {
    disabled: false,
    comment: '',
    ipv6: false,
    peerType: 'ip',
    peerIp: '',
    peerFqdn: '',
    localInterface: '',
    localIp: '',
    usePeerId: false,
    peerIdType: 'ipaddr',
    peerIdValue: '',
    peerIdMatching: 'exact',
    useLocalId: false,
    localIdType: 'ipaddr',
    localIdValue: '',
    authMode: 'psk',
    psk: '',
    hasExistingPsk: false,
    certLocal: '',
    certProfile: '',
    version: 'ikev2-preferred',
    cryptoProfile: 'default',
    exchangeMode: 'auto',
    natTraversal: true,
    natKeepAlive: '20',
    udpChecksum: false,
    passiveMode: false,
    fragmentation: false,
    dpdEnabled: true,
    dpdInterval: '5',
    dpdRetry: '5'
  }
}

export function applyEditor(editor: IkeGwEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setBool(entry, 'disabled', editor.disabled)
  setBool(entry, 'ipv6', editor.ipv6)
  setText(entry, 'comment', editor.comment.trim())

  removeChildren(entry, 'peer-address')
  const peer = emptyElement('peer-address')
  if (editor.peerType === 'ip') setText(peer, 'ip', editor.peerIp.trim())
  else if (editor.peerType === 'fqdn') setText(peer, 'fqdn', editor.peerFqdn.trim())
  else peer.children.push(emptyElement('dynamic'))
  entry.children.push(peer)

  const existingLocal = childOf(editor.entry, 'local-address')
  const local = existingLocal ? cloneElement(existingLocal) : emptyElement('local-address')
  setText(local, 'interface', editor.localInterface.trim())
  const localIp = editor.localIp.trim()
  removeChildren(local, 'ip')
  removeChildren(local, 'floating-ip')
  if (localIp) setText(local, 'ip', localIp)
  removeChildren(entry, 'local-address')
  entry.children.push(local)

  removeChildren(entry, 'peer-id')
  if (editor.usePeerId) {
    const node = emptyElement('peer-id')
    setText(node, 'type', editor.peerIdType)
    setText(node, 'id', editor.peerIdValue.trim())
    setText(node, 'matching', editor.peerIdMatching)
    entry.children.push(node)
  }
  removeChildren(entry, 'local-id')
  if (editor.useLocalId) {
    const node = emptyElement('local-id')
    setText(node, 'type', editor.localIdType)
    setText(node, 'id', editor.localIdValue.trim())
    entry.children.push(node)
  }

  const existingAuth = childOf(editor.entry, 'authentication')
  const auth = existingAuth ? cloneElement(existingAuth) : emptyElement('authentication')
  removeChildren(auth, 'pre-shared-key')
  removeChildren(auth, 'certificate')
  if (editor.authMode === 'psk') {
    const existingPsk = existingAuth ? childOf(existingAuth, 'pre-shared-key') : null
    const pskNode = existingPsk ? cloneElement(existingPsk) : emptyElement('pre-shared-key')
    if (editor.psk) setText(pskNode, 'key', editor.psk)
    auth.children.push(pskNode)
  } else {
    const existingCert = existingAuth ? childOf(existingAuth, 'certificate') : null
    const cert = existingCert ? cloneElement(existingCert) : emptyElement('certificate')
    let localCert = childOf(cert, 'local-certificate')
    if (!localCert) {
      localCert = emptyElement('local-certificate')
      cert.children.push(localCert)
    }
    setText(localCert, 'name', editor.certLocal.trim())
    setText(cert, 'certificate-profile', editor.certProfile.trim())
    auth.children.push(cert)
  }
  removeChildren(entry, 'authentication')
  entry.children.push(auth)

  const existingProtocol = childOf(editor.entry, 'protocol')
  const protocol = existingProtocol ? cloneElement(existingProtocol) : emptyElement('protocol')
  setText(protocol, 'version', editor.version)
  const existingV1 = existingProtocol ? childOf(existingProtocol, 'ikev1') : null
  const existingV2 = existingProtocol ? childOf(existingProtocol, 'ikev2') : null
  removeChildren(protocol, 'ikev1')
  removeChildren(protocol, 'ikev2')
  const needV1 = editor.version !== 'ikev2'
  const needV2 = editor.version !== 'ikev1'
  if (needV1) {
    const v1 = existingV1 ? cloneElement(existingV1) : emptyElement('ikev1')
    setText(v1, 'exchange-mode', editor.exchangeMode)
    setText(v1, 'ike-crypto-profile', editor.cryptoProfile.trim() || 'default')
    const existingDpd1 = existingV1 ? childOf(existingV1, 'dpd') : null
    const dpd1 = existingDpd1 ? cloneElement(existingDpd1) : emptyElement('dpd')
    setBool(dpd1, 'enable', editor.dpdEnabled)
    setText(dpd1, 'interval', editor.dpdInterval.trim())
    setText(dpd1, 'retry', editor.dpdRetry.trim())
    removeChildren(v1, 'dpd')
    v1.children.push(dpd1)
    protocol.children.push(v1)
  }
  if (needV2) {
    const v2 = existingV2 ? cloneElement(existingV2) : emptyElement('ikev2')
    setText(v2, 'ike-crypto-profile', editor.cryptoProfile.trim() || 'default')
    const existingDpd2 = existingV2 ? childOf(existingV2, 'dpd') : null
    const dpd2 = existingDpd2 ? cloneElement(existingDpd2) : emptyElement('dpd')
    setBool(dpd2, 'enable', editor.dpdEnabled)
    setText(dpd2, 'interval', editor.dpdInterval.trim())
    removeChildren(v2, 'dpd')
    v2.children.push(dpd2)
    protocol.children.push(v2)
  }
  removeChildren(entry, 'protocol')
  entry.children.push(protocol)

  const existingCommon = childOf(editor.entry, 'protocol-common')
  const common = existingCommon ? cloneElement(existingCommon) : emptyElement('protocol-common')
  const existingNat = existingCommon ? childOf(existingCommon, 'nat-traversal') : null
  const nat = existingNat ? cloneElement(existingNat) : emptyElement('nat-traversal')
  setBool(nat, 'enable', editor.natTraversal)
  setText(nat, 'keep-alive-interval', editor.natKeepAlive.trim())
  setBool(nat, 'udp-checksum-enable', editor.udpChecksum)
  removeChildren(common, 'nat-traversal')
  common.children.push(nat)
  setBool(common, 'passive-mode', editor.passiveMode)
  const existingFrag = existingCommon ? childOf(existingCommon, 'fragmentation') : null
  const frag = existingFrag ? cloneElement(existingFrag) : emptyElement('fragmentation')
  setBool(frag, 'enable', editor.fragmentation)
  removeChildren(common, 'fragmentation')
  common.children.push(frag)
  removeChildren(entry, 'protocol-common')
  entry.children.push(common)
  return entry
}

function validIPv4(value: string): boolean {
  const parts = value.split('.')
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255)
}

export function validIp(value: string): boolean {
  return validIPv4(value) || /^[0-9a-fA-F:]+$/.test(value) && value.includes(':')
}

export function validIdentifier(type: IdType, value: string): boolean {
  if (type === 'ipaddr') return validIp(value)
  if (type === 'ufqdn') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
  return /^[A-Za-z0-9._-]+$/.test(value)
}

export function IkeGatewaysPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'ike' },
      { key: 'gateway' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/ike/gateway`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<string[]>([])
  const [cryptoProfiles, setCryptoProfiles] = useState<string[]>(['default'])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<IkeGwEditor | null>(null)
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
        const ifaceSteps: PathStep[] = [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'network' },
          { key: 'interface' }
        ]
        const cryptoSteps: PathStep[] = [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'network' },
          { key: 'ike' },
          { key: 'crypto-profiles' },
          { key: 'ike-crypto-profiles' }
        ]
        const [result, ifaceResult, cryptoResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(
            window.pa.executeRawApi({
              action: 'get',
              xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface`
            })
          ).catch((ifaceError) => {
            if (isMissingNodeError(ifaceError)) return { raw: '' } as { raw: string }
            throw ifaceError
          }),
          unwrap(
            window.pa.executeRawApi({
              action: 'get',
              xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/network/ike/crypto-profiles/ike-crypto-profiles`
            })
          ).catch((cryptoError) => {
            if (isMissingNodeError(cryptoError)) return { raw: '' } as { raw: string }
            throw cryptoError
          })
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
        setInterfaces(collectInterfaceNames(parseConfigResponse(ifaceResult.raw, ifaceSteps)))
        const cryptoNode = parseConfigResponse(cryptoResult.raw, cryptoSteps)
        const names = (cryptoNode?.children ?? [])
          .filter((child) => child.tag === 'entry' && child.attributes.name)
          .map((child) => child.attributes.name)
        setCryptoProfiles([...new Set(['default', ...names])])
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
      return [
        entry.attributes.name ?? '',
        data.peerIp,
        data.peerFqdn,
        data.localInterface,
        data.cryptoProfile,
        data.version
      ].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const interfaceOptions = useMemo(() => {
    const values = new Set(interfaces)
    if (editor?.localInterface) values.add(editor.localInterface)
    return [...values]
  }, [editor, interfaces])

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
    setEditor({ isNew: true, originalName: '', name, ...readEditor(entry), psk: '', entry: null })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<IkeGwEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this IKE gateway will be lost on close.' : '当前 IKE 网关的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter an IKE gateway name.' : '请输入 IKE 网关名称。')
      return
    }
    if (!/^[A-Za-z][A-Za-z0-9._-]*$/.test(name) || name.length > 63) {
      setFormError(isEnglish ? 'Gateway name must start with a letter and contain 1–63 letters, numbers, dots, underscores or hyphens.' : '网关名称需以字母开头，1–63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'An IKE gateway with this name already exists.' : '已存在同名 IKE 网关。')
      return
    }
    if (editor.peerType === 'ip' && !validIp(editor.peerIp.trim())) {
      setFormError(isEnglish ? 'Enter a valid IPv4 or IPv6 peer address.' : '请输入有效的 IPv4 或 IPv6 对端地址。')
      return
    }
    if (editor.peerType === 'fqdn' && !/^[A-Za-z0-9._-]+$/.test(editor.peerFqdn.trim())) {
      setFormError(isEnglish ? 'Enter a valid FQDN for the peer gateway.' : '请输入有效的对端网关 FQDN。')
      return
    }
    if (!editor.localInterface.trim()) {
      setFormError(isEnglish ? 'Select the local interface for the IKE gateway.' : '请选择 IKE 网关的本地接口。')
      return
    }
    if (interfaces.length > 0 && !interfaces.includes(editor.localInterface)) {
      setFormError(isEnglish ? 'Select a local interface that exists on this device.' : '请选择设备上已存在的本地接口；如列表为空，请先到 网络 > 接口 创建接口。')
      return
    }
    if (editor.localIp.trim() && !/^[0-9a-fA-F.:/]+$/.test(editor.localIp.trim())) {
      setFormError(isEnglish ? 'Local IP must be a valid IP address (include the mask when specifying an interface address, for example 192.168.240.1/24).' : '本地 IP 必须为有效地址；若指定接口地址请包含掩码，例如 192.168.240.1/24。')
      return
    }
    if (editor.usePeerId && !validIdentifier(editor.peerIdType, editor.peerIdValue.trim())) {
      setFormError(isEnglish ? 'Peer ID does not match the selected ID type.' : '对端 ID 与所选标识类型不匹配，请检查格式。')
      return
    }
    if (editor.useLocalId && !validIdentifier(editor.localIdType, editor.localIdValue.trim())) {
      setFormError(isEnglish ? 'Local ID does not match the selected ID type.' : '本端 ID 与所选标识类型不匹配，请检查格式。')
      return
    }
    if (editor.authMode === 'psk') {
      if (!editor.hasExistingPsk && !editor.psk) {
        setFormError(isEnglish ? 'Enter a pre-shared key.' : '请填写预共享密钥。')
        return
      }
      if (editor.psk.length > 255 || editor.psk.startsWith('$')) {
        setFormError(isEnglish ? 'Pre-shared key cannot start with "$" and must be at most 255 characters.' : '预共享密钥不能以 $ 开头，且最多 255 个字符。')
        return
      }
    } else if (!editor.certLocal.trim() || !editor.certProfile.trim()) {
      setFormError(isEnglish ? 'Enter both the local certificate and certificate profile for certificate authentication.' : '证书认证需同时填写本地证书和证书配置文件。')
      return
    }
    if (!editor.cryptoProfile.trim()) {
      setFormError(isEnglish ? 'Select an IKE crypto profile.' : '请选择 IKE 加密配置文件。')
      return
    }
    if (!/^\d+$/.test(editor.natKeepAlive.trim()) || Number(editor.natKeepAlive) < 10 || Number(editor.natKeepAlive) > 3600) {
      setFormError(isEnglish ? 'NAT keep-alive interval must be an integer between 10 and 3600 seconds.' : 'NAT 保活间隔必须是 10–3600 秒的整数。')
      return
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
          ? isEnglish ? `IKE gateway “${name}” created (not yet committed).` : `已创建 IKE 网关“${name}”（尚未提交）。`
          : isEnglish ? `IKE gateway “${name}” saved (not yet committed).` : `已保存 IKE 网关“${name}”（尚未提交）。`,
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
          ? isEnglish ? `IKE gateway “${name}” disabled (not yet committed).` : `已禁用 IKE 网关“${name}”（尚未提交）。`
          : isEnglish ? `IKE gateway “${name}” enabled (not yet committed).` : `已启用 IKE 网关“${name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Failed to toggle IKE gateway state: ' : '切换 IKE 网关状态失败：'}${messageOf(toggleError)}`, 'error')
    }
  }

  const removeEntry = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete IKE Gateway' : '删除 IKE 网关',
      message: isEnglish ? `Delete IKE gateway “${name}”?` : `确定删除 IKE 网关“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'IPSec tunnels referencing this gateway may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此网关的 IPSec 隧道可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete Gateway' : '删除网关',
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
      notify(isEnglish ? `IKE gateway “${name}” deleted (not yet committed).` : `已删除 IKE 网关“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const peerSummary = (entry: XmlElement): string => {
    const data = readEditor(entry)
    if (data.peerType === 'dynamic') return isEnglish ? 'Dynamic' : '动态'
    return data.peerType === 'fqdn' ? data.peerFqdn : data.peerIp
  }

  return (
    <div className="page ikegw-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > Network Profiles > IKE Gateways' : '网络 > 网络配置文件 > IKE 网关'}
        title={isEnglish ? 'IKE Gateways' : 'IKE 网关'}
        description={isEnglish ? 'Configure IKE gateway peer/local addresses, identities, authentication, IKE version and NAT-T options.' : '配置 IKE 网关的对端/本地地址、身份标识、认证方式、IKE 版本与 NAT-T 选项。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：IKE 网关编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load IKE gateways: ' : 'IKE 网关读取失败：'}
          {error}
          <button type="button" className="text-link ikegw-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel ikegw-panel">
        <div className="panel-toolbar ikegw-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search IKE gateways, peers or interfaces...' : '搜索 IKE 网关、对端或接口...'}
          />
          <div className="toolbar-meta ikegw-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} gateway(s)` : `共 ${filteredEntries.length} 个网关`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add IKE Gateway' : '新建 IKE 网关'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<KeyRound size={26} />}
            title={query ? (isEnglish ? 'No matching gateways' : '没有匹配的网关') : (isEnglish ? 'No IKE gateways yet' : '还没有 IKE 网关')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create an IKE gateway with peer/local addresses, PSK or certificate authentication and IKE protocol settings.'
                  : '新建 IKE 网关时填写对端/本地接口、预共享密钥或证书、IKE 版本与 NAT-T 选项即可。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add IKE Gateway' : '新建 IKE 网关'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table ikegw-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Gateway Name' : '网关名称'}</th>
                  <th>{isEnglish ? 'Peer' : '对端'}</th>
                  <th>{isEnglish ? 'Local Interface' : '本地接口'}</th>
                  <th>{isEnglish ? 'IKE / Crypto' : 'IKE / 加密'}</th>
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
                        <div className="ikegw-name">
                          <span className="ikegw-icon"><KeyRound size={16} /></span>
                          <div>
                            <strong>{name}</strong>
                            {data.disabled ? <Badge tone="neutral">{isEnglish ? 'Disabled' : '已禁用'}</Badge> : null}
                          </div>
                        </div>
                      </td>
                      <td><span className="ikegw-peer">{peerSummary(entry)}</span></td>
                      <td>{data.localInterface ? <code className="ikegw-code">{data.localInterface}</code> : <span className="muted">—</span>}</td>
                      <td>
                        <div className="ikegw-summary">
                          <span>{data.version} · {data.cryptoProfile}</span>
                          <small>{data.authMode === 'psk' ? (isEnglish ? 'Pre-shared Key' : '预共享密钥') : (isEnglish ? 'Certificate' : '证书')}{data.natTraversal ? ' · NAT-T' : ''}</small>
                        </div>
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
              ? isEnglish ? 'Add IKE Gateway' : '新建 IKE 网关'
              : isEnglish ? `Edit “${editor.name}”` : `编辑 IKE 网关“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={940}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="ikegw-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save IKE Gateway' : '保存 IKE 网关'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="ikegw-editor">
            <section className="ikegw-section">
              <div className="ikegw-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <div className="ikegw-basic-grid">
                <Field
                  label={isEnglish ? 'Gateway Name' : '网关名称'}
                  required
                  hint={isEnglish ? 'Start with a letter; up to 63 letters, numbers, ".", "_" and "-" are allowed, for example IKE-GW-HQ.' : '需以字母开头，最多 63 个字符，仅支持字母、数字、点、下划线和短横线，例如 IKE-GW-HQ。'}
                >
                  <TextInput
                    value={editor.name}
                    autoFocus={editor.isNew}
                    disabled={!editor.isNew}
                    spellCheck={false}
                    autoComplete="off"
                    maxLength={63}
                    placeholder={isEnglish ? 'for example IKE-GW-HQ' : '例如 IKE-GW-HQ'}
                    onChange={(event) => updateEditor({ name: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Comment (optional)' : '备注（可选）'} hint={isEnglish ? 'Describes the purpose of this gateway.' : '用于说明该网关的用途，可选。'}>
                  <TextInput value={editor.comment} maxLength={255} placeholder={isEnglish ? 'Optional comment' : '可选备注'} onChange={(event) => updateEditor({ comment: event.target.value })} />
                </Field>
              </div>
            </section>

            <section className="ikegw-section">
              <div className="ikegw-section-head"><h3>{isEnglish ? 'Peer & Local Address' : '对端与本地地址'}</h3></div>
              <div className="ikegw-type-grid" role="radiogroup" aria-label={isEnglish ? 'Peer address type' : '对端地址类型'}>
                {PEER_TYPES.map((option) => (
                  <button key={option.id} type="button" role="radio" aria-checked={editor.peerType === option.id} className={`ikegw-type-card ${editor.peerType === option.id ? 'is-selected' : ''}`} onClick={() => updateEditor({ peerType: option.id })}>
                    <span className="ikegw-radio" aria-hidden="true" />
                    <span><strong>{isEnglish ? option.labelEn : option.label}</strong><small>{isEnglish ? option.hintEn : option.hint}</small></span>
                  </button>
                ))}
              </div>
              <div className="ikegw-address-grid">
                {editor.peerType === 'ip' ? (
                  <Field label={isEnglish ? 'Peer IP Address' : '对端 IP 地址'} required hint={isEnglish ? 'IPv4 or IPv6 address of the remote gateway.' : '对端网关的 IPv4 或 IPv6 地址。'}>
                    <TextInput value={editor.peerIp} spellCheck={false} autoComplete="off" placeholder="203.0.113.10" aria-label={isEnglish ? 'Peer IP address' : '对端 IP 地址'} onChange={(event) => updateEditor({ peerIp: event.target.value })} />
                  </Field>
                ) : null}
                {editor.peerType === 'fqdn' ? (
                  <Field label={isEnglish ? 'Peer FQDN' : '对端 FQDN'} required hint={isEnglish ? 'Domain name resolved to reach the peer gateway.' : '用于解析对端网关地址的域名。'}>
                    <TextInput value={editor.peerFqdn} spellCheck={false} autoComplete="off" placeholder="peer.example.com" aria-label={isEnglish ? 'Peer FQDN' : '对端 FQDN'} onChange={(event) => updateEditor({ peerFqdn: event.target.value })} />
                  </Field>
                ) : null}
                <Field label={isEnglish ? 'Local Interface' : '本地接口'} required hint={isEnglish ? 'Interface used to reach the peer gateway.' : '用于连接对端网关的本地接口。'}>
                  <SelectInput value={editor.localInterface} aria-label={isEnglish ? 'Local interface' : '本地接口'} onChange={(event) => updateEditor({ localInterface: event.target.value })}>
                    <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
                    {interfaceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Local IP (optional)' : '本地 IP（可选）'} hint={isEnglish ? 'Only when the interface has multiple addresses; include the mask, for example 192.168.240.1/24.' : '仅当接口有多个地址时填写；请包含掩码，例如 192.168.240.1/24。'}>
                  <TextInput value={editor.localIp} spellCheck={false} autoComplete="off" placeholder="192.168.240.1/24" aria-label={isEnglish ? 'Local IP address' : '本地 IP 地址'} onChange={(event) => updateEditor({ localIp: event.target.value })} />
                </Field>
              </div>
              {interfaces.length === 0 ? <Notice tone="warning">{isEnglish ? 'No interfaces were found; create an interface under Network > Interfaces first.' : '尚未找到可用接口，请先到 网络 > 接口 创建接口。'}</Notice> : null}
            </section>

            <section className="ikegw-section">
              <div className="ikegw-section-head">
                <div>
                  <h3>{isEnglish ? 'Identity (Optional)' : '身份标识（可选）'}</h3>
                  <p>{isEnglish ? 'Optionally identify the peer and local gateway with an IP address, FQDN or User FQDN instead of the interface address.' : '可选地使用 IP、FQDN 或 User FQDN（邮箱）代替接口地址来识别对端与本端网关。'}</p>
                </div>
              </div>
              <div className="ikegw-id-grid">
                <div className="ikegw-id-card">
                  <Checkbox checked={editor.usePeerId} label={isEnglish ? 'Use Peer ID' : '使用对端 ID'} onChange={(event) => updateEditor({ usePeerId: event.target.checked })} />
                  {editor.usePeerId ? (
                    <div className="ikegw-id-fields">
                      <SelectInput value={editor.peerIdType} aria-label={isEnglish ? 'Peer ID type' : '对端 ID 类型'} onChange={(event) => updateEditor({ peerIdType: event.target.value as IdType })}>
                        {ID_TYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}
                      </SelectInput>
                      <TextInput value={editor.peerIdValue} placeholder={editor.peerIdType === 'ipaddr' ? '203.0.113.10' : editor.peerIdType === 'ufqdn' ? 'user@example.com' : 'peer.example.com'} aria-label={isEnglish ? 'Peer ID value' : '对端 ID 值'} onChange={(event) => updateEditor({ peerIdValue: event.target.value })} />
                      <SelectInput value={editor.peerIdMatching} aria-label={isEnglish ? 'Peer ID matching' : '对端 ID 匹配方式'} onChange={(event) => updateEditor({ peerIdMatching: event.target.value as 'exact' | 'wildcard' })}>
                        <option value="exact">{isEnglish ? 'Exact match' : '精确匹配'}</option>
                        <option value="wildcard">{isEnglish ? 'Wildcard' : '通配符匹配'}</option>
                      </SelectInput>
                    </div>
                  ) : null}
                </div>
                <div className="ikegw-id-card">
                  <Checkbox checked={editor.useLocalId} label={isEnglish ? 'Use Local ID' : '使用本端 ID'} onChange={(event) => updateEditor({ useLocalId: event.target.checked })} />
                  {editor.useLocalId ? (
                    <div className="ikegw-id-fields">
                      <SelectInput value={editor.localIdType} aria-label={isEnglish ? 'Local ID type' : '本端 ID 类型'} onChange={(event) => updateEditor({ localIdType: event.target.value as IdType })}>
                        {ID_TYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}
                      </SelectInput>
                      <TextInput value={editor.localIdValue} placeholder={editor.localIdType === 'ipaddr' ? '192.168.240.1' : editor.localIdType === 'ufqdn' ? 'user@example.com' : 'gw.example.com'} aria-label={isEnglish ? 'Local ID value' : '本端 ID 值'} onChange={(event) => updateEditor({ localIdValue: event.target.value })} />
                    </div>
                  ) : null}
                </div>
              </div>
            </section>

            <section className="ikegw-section">
              <div className="ikegw-section-head">
                <div>
                  <h3>{isEnglish ? 'Authentication' : '认证'}</h3>
                  <p>{isEnglish ? 'Use a pre-shared key or certificate authentication; advanced certificate options on existing gateways are preserved.' : '可使用预共享密钥或证书认证；编辑已有网关时，证书认证的高级选项会原样保留。'}</p>
                </div>
              </div>
              <div className="ikegw-auth-grid" role="radiogroup" aria-label={isEnglish ? 'Authentication mode' : '认证方式'}>
                <button type="button" role="radio" aria-checked={editor.authMode === 'psk'} className={`ikegw-auth-card ${editor.authMode === 'psk' ? 'is-selected' : ''}`} onClick={() => updateEditor({ authMode: 'psk' })}>
                  <span className="ikegw-radio" aria-hidden="true" />
                  <span><strong>{isEnglish ? 'Pre-shared Key' : '预共享密钥（PSK）'}</strong><small>{isEnglish ? 'Mutual authentication with a shared secret.' : '使用共享密钥进行双向认证，配置最简单。'}</small></span>
                </button>
                <button type="button" role="radio" aria-checked={editor.authMode === 'certificate'} className={`ikegw-auth-card ${editor.authMode === 'certificate' ? 'is-selected' : ''}`} onClick={() => updateEditor({ authMode: 'certificate' })}>
                  <span className="ikegw-radio" aria-hidden="true" />
                  <span><strong>{isEnglish ? 'Certificate' : '证书认证'}</strong><small>{isEnglish ? 'Use local certificate and certificate profile.' : '使用本地证书与证书配置文件进行认证。'}</small></span>
                </button>
              </div>
              {editor.authMode === 'psk' ? (
                <Field
                  label={isEnglish ? 'Pre-shared Key' : '预共享密钥'}
                  required={!editor.hasExistingPsk}
                  hint={editor.hasExistingPsk ? (isEnglish ? 'A key is already configured; leave blank to keep it unchanged.' : '已有密钥；留空表示保持现有密钥不变。') : (isEnglish ? 'Maximum 255 characters; cannot start with "$".' : '最多 255 个字符，不能以 $ 开头。')}
                >
                  <TextInput
                    value={editor.psk}
                    type="password"
                    autoComplete="new-password"
                    spellCheck={false}
                    placeholder={editor.hasExistingPsk ? (isEnglish ? 'Leave blank to keep the existing key' : '留空保留现有密钥') : (isEnglish ? 'Enter a pre-shared key' : '请输入预共享密钥')}
                    aria-label={isEnglish ? 'Pre-shared key' : '预共享密钥'}
                    onChange={(event) => updateEditor({ psk: event.target.value })}
                  />
                </Field>
              ) : (
                <div className="ikegw-cert-grid">
                  <Field label={isEnglish ? 'Local Certificate' : '本地证书'} required hint={isEnglish ? 'Name of the local certificate used for IKE authentication.' : '用于 IKE 认证的本地证书名称。'}>
                    <TextInput value={editor.certLocal} spellCheck={false} autoComplete="off" placeholder={isEnglish ? 'Certificate name' : '证书名称'} aria-label={isEnglish ? 'Local certificate' : '本地证书'} onChange={(event) => updateEditor({ certLocal: event.target.value })} />
                  </Field>
                  <Field label={isEnglish ? 'Certificate Profile' : '证书配置文件'} required hint={isEnglish ? 'Profile used to validate the peer certificate.' : '用于验证对端证书的配置文件名称。'}>
                    <TextInput value={editor.certProfile} spellCheck={false} autoComplete="off" placeholder={isEnglish ? 'Certificate profile name' : '证书配置文件名称'} aria-label={isEnglish ? 'Certificate profile' : '证书配置文件'} onChange={(event) => updateEditor({ certProfile: event.target.value })} />
                  </Field>
                </div>
              )}
            </section>

            <section className="ikegw-section">
              <div className="ikegw-section-head">
                <div>
                  <h3>{isEnglish ? 'Protocol & NAT-T' : '协议与 NAT-T'}</h3>
                  <p>{isEnglish ? 'Choose IKE version and proposal profile; advanced DPD settings on existing branches are preserved.' : '选择 IKE 版本与提议配置文件；已有分支中的 DPD 等高级设置在编辑时会保留。'}</p>
                </div>
              </div>
              <div className="ikegw-proto-grid">
                <Field label={isEnglish ? 'IKE Version' : 'IKE 版本'}>
                  <SelectInput value={editor.version} aria-label={isEnglish ? 'IKE version' : 'IKE 版本'} onChange={(event) => updateEditor({ version: event.target.value as ProtocolVersion })}>
                    {VERSION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'IKE Crypto Profile' : 'IKE 加密配置文件'} hint={isEnglish ? 'Profiles are read from Network > Network Profiles > IKE Crypto.' : '候选项来自 网络 > 网络配置文件 > IKE 加密。'}>
                  <SelectInput value={editor.cryptoProfile} aria-label={isEnglish ? 'IKE crypto profile' : 'IKE 加密配置文件'} onChange={(event) => updateEditor({ cryptoProfile: event.target.value })}>
                    {[...new Set([editor.cryptoProfile, ...cryptoProfiles].filter(Boolean))].map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
                {editor.version !== 'ikev2' ? (
                  <Field label={isEnglish ? 'IKEv1 Exchange Mode' : 'IKEv1 交换模式'}>
                    <SelectInput value={editor.exchangeMode} aria-label={isEnglish ? 'IKEv1 exchange mode' : 'IKEv1 交换模式'} onChange={(event) => updateEditor({ exchangeMode: event.target.value as ExchangeMode })}>
                      {EXCHANGE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}
                    </SelectInput>
                  </Field>
                ) : null}
              </div>
              <div className="ikegw-extras">
                <div className="ikegw-nat-row">
                  <Checkbox checked={editor.natTraversal} label={isEnglish ? 'Enable NAT Traversal' : '启用 NAT 穿透（NAT-T）'} onChange={(event) => updateEditor({ natTraversal: event.target.checked })} />
                  <div className="ikegw-nat-keepalive">
                    <Field label={isEnglish ? 'NAT Keep-Alive (sec)' : 'NAT 保活间隔（秒）'} hint={isEnglish ? '10–3600; default 20.' : '10–3600，默认 20。'}>
                      <TextInput value={editor.natKeepAlive} disabled={!editor.natTraversal} inputMode="numeric" maxLength={4} aria-label={isEnglish ? 'NAT keep-alive interval' : 'NAT 保活间隔'} onChange={(event) => updateEditor({ natKeepAlive: event.target.value.replace(/[^\d]/g, '') })} />
                    </Field>
                  </div>
                  <Checkbox checked={editor.udpChecksum} disabled={!editor.natTraversal} label={isEnglish ? 'UDP Checksum' : '启用 UDP 校验和'} onChange={(event) => updateEditor({ udpChecksum: event.target.checked })} />
                </div>
                <div className="ikegw-adv-row">
                  <Checkbox checked={editor.passiveMode} label={isEnglish ? 'Passive Mode (responder only)' : '被动模式（仅响应）'} onChange={(event) => updateEditor({ passiveMode: event.target.checked })} />
                  <Checkbox checked={editor.fragmentation} label={isEnglish ? 'Enable IKE Fragmentation' : '启用 IKE 分片'} onChange={(event) => updateEditor({ fragmentation: event.target.checked })} />
                </div>
              </div>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="ikegw-editor-note">
              {isEnglish ? 'Interfaces and IKE crypto profiles are read from the candidate configuration; existing advanced fields are preserved when editing.' : '接口与 IKE 加密配置文件候选项从候选配置读取；编辑已有网关时会保留未展示的高级字段。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
