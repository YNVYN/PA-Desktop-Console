import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Copy, FileDown } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement, isMissingNodeError, parseConfigResponse, serializeElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicNetworkProfiles.css'

const DEVICE_NAME = 'localhost.localdomain'
const BASE = `/config/devices/entry[@name='${DEVICE_NAME}']/network/profiles/zone-protection-profile`
const FLOOD_KEYS = ['tcp-syn', 'udp', 'icmp', 'icmpv6', 'other-ip'] as const
type FloodKey = (typeof FLOOD_KEYS)[number]
type FloodState = { key: FloodKey; enable: boolean; action: 'red' | 'syn-cookies'; alarm: string; activate: string; maximal: string }
type ScanState = { key: string; name: string; action: 'allow' | 'alert' | 'block' | 'block-ip'; trackBy: 'source' | 'source-and-destination'; duration: string; interval: string; threshold: string; entry: XmlElement | null }
type ProtocolState = { key: string; name: string; etherType: string; enable: boolean; entry: XmlElement | null }
type TagState = { key: string; name: string; tag: string; enable: boolean; entry: XmlElement | null }
type BoolKey = (typeof BOOL_FIELDS)[number]
type ZoneTab = 'flood' | 'recon' | 'packet' | 'protocol' | 'sgt' | 'inspect'
type ZoneEditor = {
  isNew: boolean
  originalName: string
  name: string
  description: string
  floods: Record<FloodKey, FloodState>
  scans: ScanState[]
  whiteList: string[]
  bools: Record<string, boolean>
  enums: { tcpRejectNonSyn: string; stripMptcpOption: string; asymmetricPath: string }
  ipv6: Record<string, boolean>
  nonIpListType: string
  protocols: ProtocolState[]
  tags: TagState[]
  entry: XmlElement | null
}
type ZoneRow = Omit<ZoneEditor, 'isNew' | 'originalName' | 'entry'> & { key: string; entry: XmlElement }

const BOOL_FIELDS = [
  'discard-ip-spoof', 'discard-ip-frag', 'discard-icmp-ping-zero-id', 'discard-icmp-frag', 'discard-icmp-large-packet', 'discard-icmp-error',
  'suppress-icmp-timeexceeded', 'suppress-icmp-needfrag', 'discard-strict-source-routing', 'discard-loose-source-routing', 'discard-timestamp',
  'discard-record-route', 'discard-security', 'discard-stream-id', 'discard-unknown-option', 'discard-malformed-option',
  'discard-overlapping-tcp-segment-mismatch', 'strict-ip-check', 'remove-tcp-timestamp', 'discard-tcp-split-handshake',
  'discard-tcp-syn-with-data', 'discard-tcp-synack-with-data', 'strip-tcp-fast-open-and-data'
] as const
const BOOL_DEFAULTS: Record<string, boolean> = { 'discard-tcp-syn-with-data': true, 'discard-tcp-synack-with-data': true }
const BOOL_LABELS: Record<string, { en: string; zh: string }> = {
  'discard-ip-spoof': { en: 'Discard Spoofed IP Packet', zh: '丢弃伪造 IP 包' },
  'discard-ip-frag': { en: 'Discard IP Fragment', zh: '丢弃 IP 分片' },
  'discard-icmp-ping-zero-id': { en: 'Discard ICMP Ping with Zero ID', zh: '丢弃 ID 为 0 的 ICMP Ping' },
  'discard-icmp-frag': { en: 'Discard ICMP Fragment', zh: '丢弃 ICMP 分片' },
  'discard-icmp-large-packet': { en: 'Discard Large ICMP Packet', zh: '丢弃超大 ICMP 包' },
  'discard-icmp-error': { en: 'Discard ICMP Error Packet', zh: '丢弃 ICMP 错误包' },
  'suppress-icmp-timeexceeded': { en: 'Suppress ICMP Time Exceeded', zh: '抑制 ICMP 超时' },
  'suppress-icmp-needfrag': { en: 'Suppress ICMP Need Frag', zh: '抑制 ICMP 需要分片' },
  'discard-strict-source-routing': { en: 'Discard Strict Source Routing', zh: '丢弃严格源路由' },
  'discard-loose-source-routing': { en: 'Discard Loose Source Routing', zh: '丢弃松散源路由' },
  'discard-timestamp': { en: 'Discard Timestamp Option', zh: '丢弃时间戳选项' },
  'discard-record-route': { en: 'Discard Record Route Option', zh: '丢弃记录路由选项' },
  'discard-security': { en: 'Discard Security Option', zh: '丢弃安全选项' },
  'discard-stream-id': { en: 'Discard Stream ID Option', zh: '丢弃流 ID 选项' },
  'discard-unknown-option': { en: 'Discard Unknown IP Option', zh: '丢弃未知 IP 选项' },
  'discard-malformed-option': { en: 'Discard Malformed IP Option', zh: '丢弃畸形 IP 选项' },
  'discard-overlapping-tcp-segment-mismatch': { en: 'Discard Overlapping TCP Segment', zh: '丢弃重叠 TCP 分片' },
  'strict-ip-check': { en: 'Strict IP Address Check', zh: '严格 IP 地址检查' },
  'remove-tcp-timestamp': { en: 'Remove TCP Timestamp', zh: '移除 TCP 时间戳' },
  'discard-tcp-split-handshake': { en: 'Discard TCP Split Handshake', zh: '丢弃 TCP 拆分握手' },
  'discard-tcp-syn-with-data': { en: 'Discard TCP SYN with Data', zh: '丢弃带数据的 TCP SYN' },
  'discard-tcp-synack-with-data': { en: 'Discard TCP SYN-ACK with Data', zh: '丢弃带数据的 TCP SYN-ACK' },
  'strip-tcp-fast-open-and-data': { en: 'Strip TCP Fast Open and Data', zh: '剥离 TCP Fast Open 和数据' }
}
const IPV6_KEYS = ['routing-header-0', 'routing-header-1', 'routing-header-3', 'routing-header-4-252', 'routing-header-253', 'routing-header-254', 'routing-header-255', 'ipv4-compatible-address', 'multicast-source', 'anycast-source', 'options-invalid-ipv6-discard', 'icmpv6-too-big-small-mtu-discard', 'needless-fragment-hdr', 'reserved-field-set-discard']
const IPV6_DEFAULTS: Record<string, boolean> = { 'routing-header-0': true, 'routing-header-1': true, 'routing-header-4-252': true, 'routing-header-255': true, 'multicast-source': true }
const IPV6_LABELS: Record<string, { en: string; zh: string }> = {
  'routing-header-0': { en: 'Routing Header Type 0', zh: '路由头类型 0' },
  'routing-header-1': { en: 'Routing Header Type 1', zh: '路由头类型 1' },
  'routing-header-3': { en: 'Routing Header Type 3', zh: '路由头类型 3' },
  'routing-header-4-252': { en: 'Routing Header Type 4-252', zh: '路由头类型 4-252' },
  'routing-header-253': { en: 'Routing Header Type 253', zh: '路由头类型 253' },
  'routing-header-254': { en: 'Routing Header Type 254', zh: '路由头类型 254' },
  'routing-header-255': { en: 'Routing Header Type 255', zh: '路由头类型 255' },
  'ipv4-compatible-address': { en: 'IPv4-Compatible Address', zh: 'IPv4 兼容地址' },
  'multicast-source': { en: 'Multicast Source', zh: '组播源' },
  'anycast-source': { en: 'Anycast Source', zh: '任播源' },
  'options-invalid-ipv6-discard': { en: 'Invalid IPv6 Options', zh: '无效 IPv6 选项' },
  'icmpv6-too-big-small-mtu-discard': { en: 'ICMPv6 Too Big with Small MTU', zh: 'ICMPv6 Too Big 小 MTU' },
  'needless-fragment-hdr': { en: 'Needless Fragment Header', zh: '无用的分片头' },
  'reserved-field-set-discard': { en: 'Reserved Field Set', zh: '保留字段被设置' }
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null { return parent?.children.find((child) => child.tag === tag) ?? null }
function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string { return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback }
function readBool(parent: XmlElement | null | undefined, tag: string, fallback: boolean): boolean {
  const node = parent?.children.find((child) => child.tag === tag)
  if (!node) return fallback
  return node.text?.trim() === 'yes'
}
function setText(parent: XmlElement, tag: string, value: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  if (!value.trim()) return
  const node = emptyElement(tag); node.text = value.trim(); parent.children.push(node)
}
function setBool(parent: XmlElement, tag: string, value: boolean): void { setText(parent, tag, value ? 'yes' : 'no') }
function removeChild(parent: XmlElement, tag: string): void { parent.children = parent.children.filter((child) => child.tag !== tag) }
function defaultFlood(key: FloodKey): FloodState { return { key, enable: false, action: 'red', alarm: '10000', activate: '10000', maximal: '40000' } }
function emptyFloods(): Record<FloodKey, FloodState> { return Object.fromEntries(FLOOD_KEYS.map((key) => [key, defaultFlood(key)])) as Record<FloodKey, FloodState> }
function emptyEditor(): ZoneEditor {
  return {
    isNew: true, originalName: '', name: '', description: '', floods: emptyFloods(), scans: [], whiteList: [],
    bools: Object.fromEntries(BOOL_FIELDS.map((key) => [key, Boolean(BOOL_DEFAULTS[key])])),
    enums: { tcpRejectNonSyn: 'global', stripMptcpOption: 'global', asymmetricPath: 'global' },
    ipv6: Object.fromEntries(IPV6_KEYS.map((key) => [key, Boolean(IPV6_DEFAULTS[key])])),
    nonIpListType: 'exclude', protocols: [], tags: [], entry: null
  }
}
function readAction(entry: XmlElement): Pick<ScanState, 'action' | 'trackBy' | 'duration'> {
  const actionNode = childOf(entry, 'action')
  const blockIp = childOf(actionNode, 'block-ip')
  if (blockIp) return { action: 'block-ip', trackBy: readText(blockIp, 'track-by', 'source') === 'source-and-destination' ? 'source-and-destination' : 'source', duration: readText(blockIp, 'duration', '300') || '300' }
  const action = ['allow', 'alert', 'block'].find((tag) => childOf(actionNode, tag)) ?? 'block'
  return { action: action as ScanState['action'], trackBy: 'source', duration: '300' }
}
function readFlood(entry: XmlElement, key: FloodKey): FloodState {
  const base = defaultFlood(key)
  const node = childOf(childOf(entry, 'flood'), key)
  if (!node) return base
  const enable = readBool(node, 'enable', false)
  const actionNode = key === 'tcp-syn' ? childOf(node, 'choice') : null
  const action: FloodState['action'] = key === 'tcp-syn' && actionNode && childOf(actionNode, 'syn-cookies') ? 'syn-cookies' : 'red'
  const rateNode = key === 'tcp-syn' ? (action === 'syn-cookies' ? childOf(actionNode, 'syn-cookies') : childOf(actionNode, 'red')) : childOf(node, 'red')
  return { key, enable, action, alarm: readText(rateNode, 'alarm-rate', base.alarm) || base.alarm, activate: readText(rateNode, 'activate-rate', base.activate) || base.activate, maximal: readText(rateNode, 'maximal-rate', base.maximal) || base.maximal }
}
function readRow(entry: XmlElement): ZoneRow {
  const scans = (childOf(entry, 'scan')?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry').map((item) => ({
    key: `${item.attributes.name ?? 'scan'}-${Math.random().toString(36).slice(2, 8)}`, name: item.attributes.name ?? '', ...readAction(item), interval: readText(item, 'interval'), threshold: readText(item, 'threshold'), entry: cloneElement(item)
  }))
  const whiteList = (childOf(entry, 'scan-white-list')?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((item) => item.attributes.name ?? '')
  const protocols = (childOf(childOf(entry, 'non-ip-protocol'), 'protocol')?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry').map((item) => ({ key: `proto-${item.attributes.name ?? Math.random().toString(36).slice(2, 8)}`, name: item.attributes.name ?? '', etherType: readText(item, 'ether-type'), enable: readBool(item, 'enable', true), entry: cloneElement(item) }))
  const tags = (childOf(childOf(entry, 'l2-sec-group-tag-protection'), 'tags')?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry').map((item) => ({ key: `tag-${item.attributes.name ?? Math.random().toString(36).slice(2, 8)}`, name: item.attributes.name ?? '', tag: readText(item, 'tag'), enable: readBool(item, 'enable', true), entry: cloneElement(item) }))
  return {
    key: entry.attributes.name ?? '', name: entry.attributes.name ?? '', description: readText(entry, 'description'),
    floods: Object.fromEntries(FLOOD_KEYS.map((key) => [key, readFlood(entry, key)])) as Record<FloodKey, FloodState>,
    scans, whiteList,
    bools: Object.fromEntries(BOOL_FIELDS.map((key) => [key, readBool(entry, key, Boolean(BOOL_DEFAULTS[key]))])),
    enums: { tcpRejectNonSyn: readText(entry, 'tcp-reject-non-syn', 'global'), stripMptcpOption: readText(entry, 'strip-mptcp-option', 'global'), asymmetricPath: readText(entry, 'asymmetric-path', 'global') },
    ipv6: Object.fromEntries(IPV6_KEYS.map((key) => [key, readBool(childOf(entry, 'ipv6'), key, Boolean(IPV6_DEFAULTS[key]))])),
    nonIpListType: readText(childOf(entry, 'non-ip-protocol'), 'list-type', 'exclude'), protocols, tags, entry: entry
  }
}
function toEditor(row: ZoneRow): ZoneEditor {
  return { ...row, isNew: false, originalName: row.name, entry: cloneElement(row.entry), floods: Object.fromEntries(FLOOD_KEYS.map((key) => [key, { ...row.floods[key] }])) as Record<FloodKey, FloodState>, scans: row.scans.map((item) => ({ ...item, entry: item.entry ? cloneElement(item.entry) : null })), protocols: row.protocols.map((item) => ({ ...item, entry: item.entry ? cloneElement(item.entry) : null })), tags: row.tags.map((item) => ({ ...item, entry: item.entry ? cloneElement(item.entry) : null })), whiteList: [...row.whiteList], bools: { ...row.bools }, enums: { ...row.enums }, ipv6: { ...row.ipv6 } }
}
function validName(value: string): boolean { return /^[A-Za-z0-9][A-Za-z0-9._-]{0,30}$/.test(value) }
function validRate(value: string, min = 0, max = 2000000): boolean { const num = Number(value); return Number.isFinite(num) && num >= min && num <= max }
function applyScan(entry: XmlElement, scan: ScanState): void {
  setText(entry, 'interval', scan.interval); setText(entry, 'threshold', scan.threshold); removeChild(entry, 'action')
  const actionNode = emptyElement('action')
  if (scan.action === 'block-ip') { const block = emptyElement('block-ip'); setText(block, 'track-by', scan.trackBy); setText(block, 'duration', scan.duration); actionNode.children.push(block) } else actionNode.children.push(emptyElement(scan.action))
  entry.children.push(actionNode)
}
function applyEditor(editor: ZoneEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim(); setText(entry, 'description', editor.description)
  const existingFlood = childOf(entry, 'flood'); const flood = existingFlood ? cloneElement(existingFlood) : emptyElement('flood')
  for (const key of FLOOD_KEYS) removeChild(flood, key)
  for (const key of FLOOD_KEYS) {
    const floodState = editor.floods[key]
    if (!floodState.enable) continue
    const node = emptyElement(key); setBool(node, 'enable', true)
    const rate = (name: string): XmlElement => { const item = emptyElement(name); setText(item, 'alarm-rate', floodState.alarm); setText(item, 'activate-rate', floodState.activate); setText(item, 'maximal-rate', floodState.maximal); return item }
    if (key === 'tcp-syn') { const choice = emptyElement('choice'); choice.children.push(rate(floodState.action)); node.children.push(choice) } else node.children.push(rate('red'))
    flood.children.push(node)
  }
  removeChild(entry, 'flood'); if (flood.children.length > 0) entry.children.push(flood)
  removeChild(entry, 'scan'); removeChild(entry, 'scan-white-list')
  if (editor.scans.length > 0) { const scan = emptyElement('scan'); for (const item of editor.scans) { const node = item.entry ? cloneElement(item.entry) : emptyElement('entry', { name: item.name.trim() }); node.attributes.name = item.name.trim(); applyScan(node, item); scan.children.push(node) } entry.children.push(scan) }
  if (editor.whiteList.length > 0) { const list = emptyElement('scan-white-list'); for (const item of editor.whiteList) if (item.trim()) list.children.push(emptyElement('entry', { name: item.trim() })); entry.children.push(list) }
  for (const key of BOOL_FIELDS) setBool(entry, key, Boolean(editor.bools[key]))
  setText(entry, 'tcp-reject-non-syn', editor.enums.tcpRejectNonSyn); setText(entry, 'strip-mptcp-option', editor.enums.stripMptcpOption); setText(entry, 'asymmetric-path', editor.enums.asymmetricPath)
  const ipv6 = childOf(entry, 'ipv6') ?? emptyElement('ipv6'); for (const key of IPV6_KEYS) setBool(ipv6, key, Boolean(editor.ipv6[key])); removeChild(entry, 'ipv6'); entry.children.push(ipv6)
  removeChild(entry, 'non-ip-protocol')
  if (editor.protocols.length > 0 || editor.nonIpListType !== 'exclude') { const nonIp = emptyElement('non-ip-protocol'); setText(nonIp, 'list-type', editor.nonIpListType); if (editor.protocols.length > 0) { const list = emptyElement('protocol'); for (const item of editor.protocols) { const node = item.entry ? cloneElement(item.entry) : emptyElement('entry', { name: item.name.trim() }); node.attributes.name = item.name.trim(); setText(node, 'ether-type', item.etherType); setBool(node, 'enable', item.enable); list.children.push(node) } nonIp.children.push(list) } entry.children.push(nonIp) }
  removeChild(entry, 'l2-sec-group-tag-protection')
  if (editor.tags.length > 0) { const protection = emptyElement('l2-sec-group-tag-protection'); const list = emptyElement('tags'); for (const item of editor.tags) { const node = item.entry ? cloneElement(item.entry) : emptyElement('entry', { name: item.name.trim() }); node.attributes.name = item.name.trim(); setText(node, 'tag', item.tag); setBool(node, 'enable', item.enable); list.children.push(node) } protection.children.push(list); entry.children.push(protection) }
  return entry
}

export function ClassicZoneProtectionPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<ZoneRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [editor, setEditor] = useState<ZoneEditor | null>(null)
  const [tab, setTab] = useState<ZoneTab>('flood')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const steps: PathStep[] = useMemo(() => [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'profiles' }, { key: 'zone-protection-profile' }], [])
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true); setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map(readRow))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else { setError(messageOf(loadError)); setEntries([]) }
      } finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [reloadKey, steps])
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    return needle ? sorted.filter((row) => [row.name, row.description, row.scans.map((item) => item.name).join(' ')].join(' ').toLowerCase().includes(needle)) : sorted
  }, [entries, query])
  const selectedRows = useMemo(() => rows.filter((row) => selected.includes(row.key)), [rows, selected])
  const updateEditor = (patch: Partial<ZoneEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setDirty(true); setFormError('') }
  const openCreate = (): void => { setEditor(emptyEditor()); setTab('flood'); setDirty(false); setFormError('') }
  const openEdit = (row: ZoneRow): void => { setEditor(toEditor(row)); setTab('flood'); setDirty(false); setFormError('') }
  const cloneSelected = (): void => { if (selectedRows.length !== 1) return; const row = selectedRows[0]; setEditor({ ...toEditor(row), isNew: true, originalName: '', name: uniqueCopyName(row.name, entries.map((item) => item.name), 31), entry: null }); setTab('flood'); setDirty(false); setFormError('') }
  const closeEditor = async (): Promise<void> => { if (dirty) { const ok = await confirm({ title: isEnglish ? 'Discard changes?' : '放弃修改？', message: isEnglish ? 'The Zone Protection profile has unsaved changes.' : '区域保护配置文件有未保存的修改。', confirmLabel: isEnglish ? 'Discard' : '放弃', danger: true }); if (!ok) return } setEditor(null); setDirty(false); setFormError('') }
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!validName(name)) { setFormError(isEnglish ? 'Profile name must start with a letter/digit and use 1-31 letters, digits, dots, underscores or hyphens.' : '配置文件名称需以字母/数字开头，长度 1-31，只能包含字母、数字、点、下划线和连字符。'); return }
    if (editor.isNew && entries.some((row) => row.name === name)) { setFormError(isEnglish ? 'A Zone Protection profile with this name already exists.' : '已存在同名区域保护配置文件。'); return }
    for (const key of FLOOD_KEYS) { const item = editor.floods[key]; if (item.enable && (!validRate(item.alarm) || !validRate(item.activate) || !validRate(item.maximal))) { setFormError(isEnglish ? `Flood protection rates for ${key} must be 0-2000000.` : `${key} 的洪泛防护速率必须为 0-2000000。`); return } }
    for (const item of editor.scans) { if (!/^\d{1,16}$/.test(item.name.trim())) { setFormError(isEnglish ? 'Scan threat ID must be 1-16 digits.' : '扫描威胁 ID 必须为 1-16 位数字。'); return } if (item.interval && !validRate(item.interval, 2, 65535)) { setFormError(isEnglish ? 'Scan interval must be 2-65535.' : '扫描间隔必须为 2-65535。'); return } if (item.threshold && !validRate(item.threshold, 2, 65535)) { setFormError(isEnglish ? 'Scan threshold must be 2-65535.' : '扫描阈值必须为 2-65535。'); return } if (item.action === 'block-ip' && !validRate(item.duration, 1, 3600)) { setFormError(isEnglish ? 'Block-IP duration must be 1-3600 seconds.' : 'Block-IP 持续时间必须为 1-3600 秒。'); return } }
    for (const item of editor.protocols) { if (!item.name.trim() || !/^0[xX][0-9A-Fa-f]{4}$/.test(item.etherType.trim())) { setFormError(isEnglish ? 'Protocol name and EtherType (0x0000) are required.' : '协议名称和 EtherType（0x0000）为必填项。'); return } }
    for (const item of editor.tags) { if (!item.name.trim() || !/^((0|[1-9]\d{0,4})|((0|[1-9]\d{0,4})-(0|[1-9]\d{0,4})))$/.test(item.tag.trim())) { setFormError(isEnglish ? 'SGT name and tag/range are required.' : 'SGT 名称和标签/范围不能为空。'); return } }
    setSaving(true); setFormError('')
    try {
      const entry = applyEditor(editor)
      if (editor.isNew) await unwrap(window.pa.executeRawApi({ action: 'set', xpath: BASE, element: serializeElement(entry) }))
      else await unwrap(window.pa.executeRawApi({ action: 'edit', xpath: `${BASE}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(isEnglish ? `Zone Protection profile "${name}" saved to candidate configuration.` : `区域保护配置文件“${name}”已保存到候选配置。`, 'success')
      setEditor(null); setDirty(false); reload()
    } catch (saveError) { setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`) } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (selectedRows.length === 0 || offline) return
    const ok = await confirm({ title: isEnglish ? 'Delete Zone Protection Profile' : '删除区域保护配置文件', message: selectedRows.length === 1 ? (isEnglish ? `Delete profile "${selectedRows[0].name}"?` : `确定删除配置文件“${selectedRows[0].name}”吗？`) : (isEnglish ? `Delete ${selectedRows.length} selected profiles?` : `确定删除选中的 ${selectedRows.length} 个配置文件吗？`), confirmLabel: isEnglish ? 'Delete' : '删除', danger: true })
    if (!ok) return
    setSaving(true)
    try { for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` })); notify(isEnglish ? `${selectedRows.length} Zone Protection profile(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个区域保护配置文件（尚未提交）。`, 'success'); setSelected([]); reload() } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') } finally { setSaving(false) }
  }
  const exportCsv = (): void => { const header = ['Name', 'Description', 'SYN Flood', 'UDP Flood', 'ICMP Flood', 'ICMPv6 Flood', 'Other IP Flood', 'TCP Port Scan', 'UDP Port Scan', 'Host Sweep', 'IP Protocol Scan']; const lines = rows.map((row) => [row.name, row.description, ...FLOOD_KEYS.map((key) => row.floods[key].enable ? `${row.floods[key].alarm}/${row.floods[key].activate}/${row.floods[key].maximal}` : ''), ...['8001', '8002', '8003', '8004'].map((id) => row.scans.find((item) => item.name === id)?.action ?? '')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')); const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'zone-protection-profiles.csv'; anchor.click(); URL.revokeObjectURL(url) }
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 170, render: (row: ZoneRow) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    ...FLOOD_KEYS.map((key) => ({ key: `flood-${key}`, label: isEnglish ? ({ 'tcp-syn': 'SYN FLOOD', udp: 'UDP FLOOD', icmp: 'ICMP FLOOD', icmpv6: 'ICMPV6 FLOOD', 'other-ip': 'OTHER IP FLOOD' } as Record<FloodKey, string>)[key] : `${key === 'tcp-syn' ? 'SYN' : key === 'other-ip' ? '其他 IP' : key.toUpperCase()} 洪泛`, width: 125, render: (row: ZoneRow) => row.floods[key].enable ? `${row.floods[key].alarm}/${row.floods[key].activate}/${row.floods[key].maximal}` : '—' })),
    ...['8001', '8002', '8003', '8004'].map((id, index) => ({ key: `scan-${id}`, label: isEnglish ? ['TCP PORT SCAN', 'UDP PORT SCAN', 'HOST SWEEP', 'IP PROTOCOL SCAN'][index] : ['TCP 端口扫描', 'UDP 端口扫描', '主机扫描', 'IP 协议扫描'][index], width: 120, render: (row: ZoneRow) => row.scans.find((item) => item.name === id)?.action ?? '—' }))
  ]
  const floodLabels: Record<FloodKey, { en: string; zh: string }> = { 'tcp-syn': { en: 'SYN', zh: 'SYN' }, udp: { en: 'UDP', zh: 'UDP' }, icmp: { en: 'ICMP', zh: 'ICMP' }, icmpv6: { en: 'ICMPv6', zh: 'ICMPv6' }, 'other-ip': { en: 'Other IP', zh: '其他 IP' } }
  const tabs: Array<{ key: ZoneTab; en: string; zh: string }> = [
    { key: 'flood', en: 'Flood Protection', zh: '洪泛防护' }, { key: 'recon', en: 'Reconnaissance Protection', zh: '侦察防护' }, { key: 'packet', en: 'Packet Based Attack Protection', zh: '基于数据包的攻击防护' }, { key: 'protocol', en: 'Protocol Protection', zh: '协议防护' }, { key: 'sgt', en: 'Ethernet SGT Protection', zh: '以太网 SGT 防护' }, { key: 'inspect', en: 'L3 & L4 Header Inspection', zh: 'L3 与 L4 报头检查' }
  ]
  const addScan = (): void => { if (!editor) return; const key = `scan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; updateEditor({ scans: [...editor.scans, { key, name: '', action: 'alert', trackBy: 'source', duration: '300', interval: '10', threshold: '2', entry: null }] }) }
  const updateScan = (key: string, patch: Partial<ScanState>): void => { if (!editor) return; updateEditor({ scans: editor.scans.map((item) => item.key === key ? { ...item, ...patch } : item) }) }
  const addProtocol = (): void => { if (!editor) return; updateEditor({ protocols: [...editor.protocols, { key: `proto-${Date.now()}`, name: '', etherType: '', enable: true, entry: null }] }) }
  const updateProtocol = (key: string, patch: Partial<ProtocolState>): void => { if (!editor) return; updateEditor({ protocols: editor.protocols.map((item) => item.key === key ? { ...item, ...patch } : item) }) }
  const addTag = (): void => { if (!editor) return; updateEditor({ tags: [...editor.tags, { key: `tag-${Date.now()}`, name: '', tag: '', enable: true, entry: null }] }) }
  const updateTag = (key: string, patch: Partial<TagState>): void => { if (!editor) return; updateEditor({ tags: editor.tags.map((item) => item.key === key ? { ...item, ...patch } : item) }) }

  return (
    <div className="cwui-page cwui-zone-protection-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：配置编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load Zone Protection profiles: ' : '区域保护配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns: [columns[0]] }, { label: isEnglish ? 'Flood Protection' : '洪泛防护', columns: columns.slice(1, 6) }, { label: isEnglish ? 'Reconnaissance Protection' : '侦察防护', columns: columns.slice(6) }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selected} onSelectKeys={setSelected} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={[
        { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline || loading },
        { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || selectedRows.length === 0 },
        { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
        { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
      ]} />
      {editor ? (
        <CwDialog title={isEnglish ? 'Zone Protection Profile' : '区域保护配置文件'} isEnglish={isEnglish} onCancel={() => void closeEditor()} onConfirm={() => void save()} confirmDisabled={saving || offline} confirmLabel={isEnglish ? 'OK' : '确定'} cancelLabel={isEnglish ? 'Cancel' : '取消'} width={980} className="cwui-zone-protection-dialog">
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}><input id="cw-zone-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} /></CwFormRow>
            <CwFormRow label={isEnglish ? 'Description' : '描述'}><input id="cw-zone-description" className="cwui-input" value={editor.description} maxLength={1023} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} /></CwFormRow>
          </div>
          <div className="cwui-dialog-tabs" role="tablist">{tabs.map((item) => <button key={item.key} type="button" role="tab" aria-selected={tab === item.key} className={`cwui-dialog-tab ${tab === item.key ? 'is-active' : ''}`} onClick={() => setTab(item.key)}>{isEnglish ? item.en : item.zh}</button>)}</div>
          {tab === 'flood' ? (
            <div className="cwui-form cwui-zone-panel">
              {FLOOD_KEYS.map((key) => { const item = editor.floods[key]; const set = (patch: Partial<FloodState>): void => updateEditor({ floods: { ...editor.floods, [key]: { ...item, ...patch } } }); return (
                <fieldset key={key} className="cwui-fieldset">
                  <legend>{isEnglish ? floodLabels[key].en : floodLabels[key].zh}</legend>
                  <CwFormRow label={isEnglish ? 'Enable' : '启用'}><label className="cwui-check"><input id={`cw-zone-flood-${key}-enable`} type="checkbox" checked={item.enable} onChange={(event) => set({ enable: event.target.checked })} /><span>{isEnglish ? 'Enable' : '启用'}</span></label></CwFormRow>
                  {key === 'tcp-syn' ? <CwFormRow label={isEnglish ? 'Action' : '操作'}><select id={`cw-zone-flood-${key}-action`} className="cwui-select" value={item.action} onChange={(event) => set({ action: event.target.value === 'syn-cookies' ? 'syn-cookies' : 'red' })}><option value="red">Random Early Drop (RED)</option><option value="syn-cookies">SYN Cookies</option></select></CwFormRow> : null}
                  <CwFormRow label={isEnglish ? 'Alarm / Activate / Maximum (connections/sec)' : '告警 / 激活 / 最大（连接/秒）'}><div className="cwui-zone-rate-row"><input aria-label={isEnglish ? `${key} alarm rate` : `${key} 告警速率`} className="cwui-input" value={item.alarm} inputMode="numeric" onChange={(event) => set({ alarm: event.target.value.replace(/[^\d]/g, '') })} /><input aria-label={isEnglish ? `${key} activate rate` : `${key} 激活速率`} className="cwui-input" value={item.activate} inputMode="numeric" onChange={(event) => set({ activate: event.target.value.replace(/[^\d]/g, '') })} /><input aria-label={isEnglish ? `${key} maximum rate` : `${key} 最大速率`} className="cwui-input" value={item.maximal} inputMode="numeric" onChange={(event) => set({ maximal: event.target.value.replace(/[^\d]/g, '') })} /></div></CwFormRow>
                </fieldset>
              ) })}
            </div>
          ) : null}
          {tab === 'recon' ? (
            <div className="cwui-form cwui-zone-panel">
              <CwFormRow label={isEnglish ? 'Scan Protection' : '扫描防护'}><div><button type="button" className="cwui-btn" id="cw-zone-add-scan" onClick={addScan}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button></div></CwFormRow>
              <div className="cwui-auth-grid-wrap"><table className="cwui-auth-grid cwui-zone-scan-grid"><thead><tr><th>{isEnglish ? 'THREAT ID' : '威胁 ID'}</th><th>{isEnglish ? 'ACTION' : '操作'}</th><th>{isEnglish ? 'TRACK BY' : '跟踪依据'}</th><th>{isEnglish ? 'DURATION' : '持续时间'}</th><th>{isEnglish ? 'INTERVAL' : '间隔'}</th><th>{isEnglish ? 'THRESHOLD' : '阈值'}</th><th /></tr></thead><tbody>{editor.scans.length === 0 ? <tr><td colSpan={7} className="cwui-auth-empty" /></tr> : editor.scans.map((item) => <tr key={item.key}><td><input className="cwui-input" value={item.name} maxLength={16} spellCheck={false} aria-label={isEnglish ? 'Threat ID' : '威胁 ID'} onChange={(event) => updateScan(item.key, { name: event.target.value.replace(/[^\d]/g, '') })} /></td><td><select className="cwui-select" value={item.action} aria-label={isEnglish ? 'Action' : '操作'} onChange={(event) => updateScan(item.key, { action: event.target.value as ScanState['action'] })}><option value="alert">Alert</option><option value="block">Block</option><option value="block-ip">Block IP</option><option value="allow">Allow</option></select></td><td><select className="cwui-select" value={item.trackBy} disabled={item.action !== 'block-ip'} aria-label={isEnglish ? 'Track by' : '跟踪依据'} onChange={(event) => updateScan(item.key, { trackBy: event.target.value as ScanState['trackBy'] })}><option value="source">Source</option><option value="source-and-destination">Source and Destination</option></select></td><td><input className="cwui-input" value={item.duration} disabled={item.action !== 'block-ip'} inputMode="numeric" aria-label={isEnglish ? 'Duration' : '持续时间'} onChange={(event) => updateScan(item.key, { duration: event.target.value.replace(/[^\d]/g, '') })} /></td><td><input className="cwui-input" value={item.interval} inputMode="numeric" aria-label={isEnglish ? 'Interval' : '间隔'} onChange={(event) => updateScan(item.key, { interval: event.target.value.replace(/[^\d]/g, '') })} /></td><td><input className="cwui-input" value={item.threshold} inputMode="numeric" aria-label={isEnglish ? 'Threshold' : '阈值'} onChange={(event) => updateScan(item.key, { threshold: event.target.value.replace(/[^\d]/g, '') })} /></td><td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Delete' : '删除'} onClick={() => updateEditor({ scans: editor.scans.filter((scan) => scan.key !== item.key) })}><CircleMinus size={13} /></button></td></tr>)}</tbody></table></div>
              <CwFormRow label={isEnglish ? 'Scan White List' : '扫描白名单'}><div><div className="cwui-tag-box">{editor.whiteList.map((item, index) => <div key={`wl-${index}`} className="cwui-zone-list-row"><input className="cwui-input" value={item} spellCheck={false} aria-label={isEnglish ? `Whitelist entry ${index + 1}` : `白名单条目 ${index + 1}`} onChange={(event) => updateEditor({ whiteList: editor.whiteList.map((value, idx) => idx === index ? event.target.value : value) })} /><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Delete' : '删除'} onClick={() => updateEditor({ whiteList: editor.whiteList.filter((_, idx) => idx !== index) })}><CircleMinus size={13} /></button></div>)}</div><button type="button" className="cwui-btn" id="cw-zone-add-whitelist" onClick={() => updateEditor({ whiteList: [...editor.whiteList, ''] })}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button></div></CwFormRow>
            </div>
          ) : null}
          {tab === 'packet' ? (
            <div className="cwui-form cwui-zone-panel">
              <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'TCP / IP Options' : 'TCP / IP 选项'}</legend>
                <CwFormRow label={isEnglish ? 'Reject Non-SYN TCP' : '拒绝非 SYN TCP'}><select id="cw-zone-tcp-reject" className="cwui-select" value={editor.enums.tcpRejectNonSyn} onChange={(event) => updateEditor({ enums: { ...editor.enums, tcpRejectNonSyn: event.target.value } })}><option value="global">Global</option><option value="yes">Yes</option><option value="no">No</option></select></CwFormRow>
                <CwFormRow label={isEnglish ? 'Strip MPTCP Option' : '剥离 MPTCP 选项'}><select id="cw-zone-strip-mptcp" className="cwui-select" value={editor.enums.stripMptcpOption} onChange={(event) => updateEditor({ enums: { ...editor.enums, stripMptcpOption: event.target.value } })}><option value="global">Global</option><option value="yes">Yes</option><option value="no">No</option></select></CwFormRow>
                <CwFormRow label={isEnglish ? 'Asymmetric Path' : '非对称路径'}><select id="cw-zone-asymmetric-path" className="cwui-select" value={editor.enums.asymmetricPath} onChange={(event) => updateEditor({ enums: { ...editor.enums, asymmetricPath: event.target.value } })}><option value="global">Global</option><option value="drop">Drop</option><option value="bypass">Bypass</option></select></CwFormRow>
              </fieldset>
              <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Packet Based Attack Protection' : '基于数据包的攻击防护'}</legend><div className="cwui-zone-check-grid">{BOOL_FIELDS.map((key) => <label key={key} className="cwui-check"><input id={`cw-zone-bool-${key}`} type="checkbox" checked={Boolean(editor.bools[key])} onChange={(event) => updateEditor({ bools: { ...editor.bools, [key]: event.target.checked } })} /><span>{isEnglish ? BOOL_LABELS[key]?.en ?? key : BOOL_LABELS[key]?.zh ?? key}</span></label>)}</div></fieldset>
            </div>
          ) : null}
          {tab === 'protocol' ? (
            <div className="cwui-form cwui-zone-panel">
              <fieldset className="cwui-fieldset"><legend>IPv6 Filtering</legend><div className="cwui-zone-check-grid">{IPV6_KEYS.map((key) => <label key={key} className="cwui-check"><input id={`cw-zone-ipv6-${key}`} type="checkbox" checked={Boolean(editor.ipv6[key])} onChange={(event) => updateEditor({ ipv6: { ...editor.ipv6, [key]: event.target.checked } })} /><span>{isEnglish ? IPV6_LABELS[key]?.en ?? key : IPV6_LABELS[key]?.zh ?? key}</span></label>)}</div></fieldset>
              <fieldset className="cwui-fieldset"><legend>{isEnglish ? 'Non-IP Protocol Protection' : '非 IP 协议防护'}</legend><CwFormRow label={isEnglish ? 'Rule Type' : '规则类型'}><select id="cw-zone-nonip-listtype" className="cwui-select" value={editor.nonIpListType} onChange={(event) => updateEditor({ nonIpListType: event.target.value })}><option value="exclude">Exclude List</option><option value="include">Include List</option></select></CwFormRow><CwFormRow label={isEnglish ? 'Protocols' : '协议'}><div><button type="button" className="cwui-btn" id="cw-zone-add-protocol" onClick={addProtocol}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button><div className="cwui-auth-grid-wrap"><table className="cwui-auth-grid cwui-zone-scan-grid"><thead><tr><th>{isEnglish ? 'NAME' : '名称'}</th><th>{isEnglish ? 'ETHERTYPE' : '以太类型'}</th><th>{isEnglish ? 'ENABLE' : '启用'}</th><th /></tr></thead><tbody>{editor.protocols.length === 0 ? <tr><td colSpan={4} className="cwui-auth-empty" /></tr> : editor.protocols.map((item) => <tr key={item.key}><td><input className="cwui-input" value={item.name} spellCheck={false} aria-label={isEnglish ? 'Protocol name' : '协议名称'} onChange={(event) => updateProtocol(item.key, { name: event.target.value })} /></td><td><input className="cwui-input" value={item.etherType} placeholder="0x0800" spellCheck={false} aria-label={isEnglish ? 'EtherType' : '以太类型'} onChange={(event) => updateProtocol(item.key, { etherType: event.target.value })} /></td><td><input type="checkbox" checked={item.enable} aria-label={isEnglish ? 'Enable' : '启用'} onChange={(event) => updateProtocol(item.key, { enable: event.target.checked })} /></td><td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Delete' : '删除'} onClick={() => updateEditor({ protocols: editor.protocols.filter((protocol) => protocol.key !== item.key) })}><CircleMinus size={13} /></button></td></tr>)}</tbody></table></div></div></CwFormRow></fieldset>
            </div>
          ) : null}
          {tab === 'sgt' ? (
            <div className="cwui-form cwui-zone-panel"><fieldset className="cwui-fieldset"><legend>Ethernet SGT Protection</legend><CwFormRow label={isEnglish ? 'Tags' : '标签'}><div><button type="button" className="cwui-btn" id="cw-zone-add-tag" onClick={addTag}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button><div className="cwui-auth-grid-wrap"><table className="cwui-auth-grid cwui-zone-scan-grid"><thead><tr><th>{isEnglish ? 'NAME' : '名称'}</th><th>{isEnglish ? 'TAG / RANGE' : '标签 / 范围'}</th><th>{isEnglish ? 'ENABLE' : '启用'}</th><th /></tr></thead><tbody>{editor.tags.length === 0 ? <tr><td colSpan={4} className="cwui-auth-empty" /></tr> : editor.tags.map((item) => <tr key={item.key}><td><input className="cwui-input" value={item.name} spellCheck={false} aria-label={isEnglish ? 'SGT name' : 'SGT 名称'} onChange={(event) => updateTag(item.key, { name: event.target.value })} /></td><td><input className="cwui-input" value={item.tag} spellCheck={false} placeholder="0-4094" aria-label={isEnglish ? 'SGT tag' : 'SGT 标签'} onChange={(event) => updateTag(item.key, { tag: event.target.value })} /></td><td><input type="checkbox" checked={item.enable} aria-label={isEnglish ? 'Enable' : '启用'} onChange={(event) => updateTag(item.key, { enable: event.target.checked })} /></td><td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Delete' : '删除'} onClick={() => updateEditor({ tags: editor.tags.filter((tag) => tag.key !== item.key) })}><CircleMinus size={13} /></button></td></tr>)}</tbody></table></div></div></CwFormRow></fieldset></div>
          ) : null}
          {tab === 'inspect' ? (
            <div className="cwui-form cwui-zone-panel"><div className="cwui-zone-preserve-note">{isEnglish ? 'L3 & L4 Header Inspection custom rules and signatures are preserved without modification. Advanced condition-tree editing is not available in this console yet; use the original Web UI for those nested rule details.' : 'L3 与 L4 报头检查的自定义规则和签名会被原样保留；本控制台暂不支持复杂条件树编辑，如需修改这些嵌套规则请使用原版 Web UI。'}</div></div>
          ) : null}
          {formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
    </div>
  )
}
