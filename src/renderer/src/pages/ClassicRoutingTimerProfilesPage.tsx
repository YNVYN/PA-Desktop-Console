import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleMinus,
  CirclePlus,
  Copy,
  FileDown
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
import { findWebUiPage, schemaPathToSteps } from '../lib/webuiConfig'
import {
  PAGE_CONFIG,
  readBool,
  readText,
  setText,
} from './RoutingTimerProfilesPage'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwPageTabs,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'

interface ClassicTimerEditor {
  isNew: boolean
  originalName: string
  name: string
  values: Record<string, string>
  entry: XmlElement | null
}

interface ClassicTimerFieldOption {
  value: string
  en: string
  zh: string
}

interface ClassicTimerField {
  key: string
  zh: string
  en: string
  min?: number
  max?: number
  def: string
  kind?: 'int' | 'bool' | 'text' | 'password' | 'enum'
  path?: string[]
  options?: ClassicTimerFieldOption[]
  optional?: boolean
  secret?: boolean
}

function timerFieldPath(field: ClassicTimerField): string[] {
  return field.path && field.path.length > 0 ? field.path : field.key.split('.')
}

function readTimerLeaf(node: XmlElement | null, path: string[]): string {
  let current = node
  for (const tag of path) current = current?.children.find((child) => child.tag === tag) ?? null
  return current?.text?.trim() ?? ''
}

function setTimerLeaf(node: XmlElement, path: string[], value: string): void {
  let current = node
  for (const tag of path.slice(0, -1)) {
    let next = current.children.find((child) => child.tag === tag)
    if (!next) {
      next = emptyElement(tag)
      current.children.push(next)
    }
    current = next
  }
  const tag = path[path.length - 1]
  current.children = current.children.filter((child) => child.tag !== tag)
  const trimmed = value.trim()
  if (trimmed !== '') {
    const leaf = emptyElement(tag)
    leaf.text = trimmed
    current.children.push(leaf)
  }
}

const TIMER_TYPE_OPTIONS: ClassicTimerFieldOption[] = [
  { value: 'type-1', en: 'Type-1', zh: '类型 1' },
  { value: 'type-2', en: 'Type-2', zh: '类型 2' }
]

const ORF_OPTIONS: ClassicTimerFieldOption[] = [
  { value: 'none', en: 'None', zh: '无' },
  { value: 'both', en: 'Both', zh: '发送和接收' },
  { value: 'receive', en: 'Receive', zh: '接收' },
  { value: 'send', en: 'Send', zh: '发送' }
]

function timerBool(key: string, en: string, zh: string, def = 'no'): ClassicTimerField {
  return { key, en, zh, def, kind: 'bool', min: 0, max: 1 }
}

function timerInt(key: string, en: string, zh: string, def: string, optional = false, min = 0, max = 2147483647): ClassicTimerField {
  return { key, en, zh, def, kind: 'int', optional, min, max }
}

function timerText(key: string, en: string, zh: string, secret = false): ClassicTimerField {
  return { key, en, zh, def: '', kind: secret ? 'password' : 'text', optional: true, secret }
}

function timerEnum(key: string, en: string, zh: string, def: string, options: ClassicTimerFieldOption[]): ClassicTimerField {
  return { key, en, zh, def, kind: 'enum', options }
}

interface RedistProtocolDef {
  key: string
  en: string
  zh: string
  metricType?: boolean
  always?: boolean
  routeMap?: boolean
}

function redistFields(prefix: string[], protocols: RedistProtocolDef[]): ClassicTimerField[] {
  const out: ClassicTimerField[] = []
  for (const protocol of protocols) {
    const base = [...prefix, protocol.key]
    const baseKey = base.join('.')
    out.push(timerBool(`${baseKey}.enable`, `${protocol.en} Enable`, `${protocol.zh}启用`, 'yes'))
    if (protocol.always) out.push(timerBool(`${baseKey}.always`, `${protocol.en} Always`, `${protocol.zh}始终`, 'yes'))
    out.push(timerInt(`${baseKey}.metric`, `${protocol.en} Metric`, `${protocol.zh}度量`, '', true, 0, 65535))
    if (protocol.metricType) out.push(timerEnum(`${baseKey}.metric-type`, `${protocol.en} Metric-Type`, `${protocol.zh}度量类型`, 'type-2', TIMER_TYPE_OPTIONS))
    if (protocol.routeMap) out.push(timerText(`${baseKey}.route-map`, `${protocol.en} Route-Map`, `${protocol.zh}路由映射`))
  }
  return out
}

function afiFields(prefix: string[], labelEn: string, labelZh: string): ClassicTimerField[] {
  return [
    timerBool(`${prefix}.enable`, `${labelEn} Enable`, `${labelZh}启用`, 'no'),
    timerBool(`${prefix}.soft-reconfig-with-stored-info`, `${labelEn} Soft Reconfiguration`, `${labelZh}软重配置`, 'yes'),
    timerBool(`${prefix}.add-path.tx-all-paths`, `${labelEn} Add-Path TX All Paths`, `${labelZh} Add-Path 发送全部路径`, 'no'),
    timerBool(`${prefix}.add-path.tx-bestpath-per-AS`, `${labelEn} Add-Path TX Bestpath Per AS`, `${labelZh} Add-Path 每 AS 最优路径`, 'no'),
    timerInt(`${prefix}.allowas-in.choice.occurrence`, `${labelEn} AllowAS-In Occurrences`, `${labelZh}允许 AS 出现次数`, '1', false, 1, 10),
    timerBool(`${prefix}.as-override`, `${labelEn} AS Override`, `${labelZh} AS 覆盖`, 'no'),
    timerBool(`${prefix}.default-originate`, `${labelEn} Default Originate`, `${labelZh}默认发起`, 'no'),
    timerInt(`${prefix}.maximum-prefix.num_prefixes`, `${labelEn} Maximum Prefixes`, `${labelZh}最大前缀数`, '1000', false, 1, 2147483647),
    timerInt(`${prefix}.maximum-prefix.threshold`, `${labelEn} Maximum Prefix Threshold`, `${labelZh}最大前缀阈值`, '100', false, 1, 100),
    timerInt(`${prefix}.maximum-prefix.action.choice.restart.interval`, `${labelEn} Max-Prefix Restart Interval (min)`, `${labelZh}最大前缀重启间隔（分钟）`, '1', false, 1, 65535),
    timerBool(`${prefix}.route-reflector-client`, `${labelEn} Route Reflector Client`, `${labelZh}路由反射器客户端`, 'no'),
    timerEnum(`${prefix}.orf.orf-prefix-list`, `${labelEn} ORF List`, `${labelZh} ORF 列表`, 'none', ORF_OPTIONS),
    timerText(`${prefix}.default-originate-map`, `${labelEn} Default Originate Route-Map`, `${labelZh}默认发起路由映射`)
  ]
}

function bgpFilterFields(prefix: string[], labelEn: string, labelZh: string): ClassicTimerField[] {
  return [
    timerText(`${prefix}.filter-list.inbound`, `${labelEn} Incoming AS-Path Access-List`, `${labelZh}入站 AS-Path 访问列表`),
    timerText(`${prefix}.filter-list.outbound`, `${labelEn} Outgoing AS-Path Access-List`, `${labelZh}出站 AS-Path 访问列表`),
    timerText(`${prefix}.inbound-network-filters.distribute-list`, `${labelEn} Incoming Access-List`, `${labelZh}入站访问列表`),
    timerText(`${prefix}.inbound-network-filters.prefix-list`, `${labelEn} Incoming Prefix-List`, `${labelZh}入站前缀列表`),
    timerText(`${prefix}.outbound-network-filters.distribute-list`, `${labelEn} Outgoing Access-List`, `${labelZh}出站访问列表`),
    timerText(`${prefix}.outbound-network-filters.prefix-list`, `${labelEn} Outgoing Prefix-List`, `${labelZh}出站前缀列表`),
    timerText(`${prefix}.route-maps.inbound`, `${labelEn} Incoming Route-Map`, `${labelZh}入站路由映射`),
    timerText(`${prefix}.route-maps.outbound`, `${labelEn} Outgoing Route-Map`, `${labelZh}出站路由映射`),
    timerText(`${prefix}.unsuppress-map`, `${labelEn} Unsuppress Route-Map`, `${labelZh}取消抑制路由映射`)
  ]
}

const BGP_REDIST_V4 = redistFields(['choice', 'ipv4', 'choice', 'unicast'], [
  { key: 'static', en: 'IPv4 Static', zh: 'IPv4 静态', routeMap: true },
  { key: 'connected', en: 'IPv4 Connected', zh: 'IPv4 直连', routeMap: true },
  { key: 'ospf', en: 'IPv4 OSPF', zh: 'IPv4 OSPF', routeMap: true },
  { key: 'rip', en: 'IPv4 RIP', zh: 'IPv4 RIP', routeMap: true }
])
const BGP_REDIST_V6 = redistFields(['choice', 'ipv6', 'choice', 'unicast'], [
  { key: 'static', en: 'IPv6 Static', zh: 'IPv6 静态', routeMap: true },
  { key: 'connected', en: 'IPv6 Connected', zh: 'IPv6 直连', routeMap: true },
  { key: 'ospfv3', en: 'IPv6 OSPFv3', zh: 'IPv6 OSPFv3', routeMap: true }
])
const OSPF_REDIST = redistFields([], [
  { key: 'static', en: 'Static', zh: '静态', metricType: true, routeMap: true },
  { key: 'connected', en: 'Connected', zh: '直连', metricType: true, routeMap: true },
  { key: 'bgp', en: 'BGP', zh: 'BGP', metricType: true, routeMap: true },
  { key: 'default-route', en: 'Default Route', zh: '默认路由', metricType: true, always: true, routeMap: false },
  { key: 'rip', en: 'RIP', zh: 'RIP', metricType: true, routeMap: true }
])
const OSPFV3_REDIST = redistFields([], [
  { key: 'static', en: 'Static', zh: '静态', metricType: true, routeMap: true },
  { key: 'connected', en: 'Connected', zh: '直连', metricType: true, routeMap: true },
  { key: 'bgp', en: 'BGP', zh: 'BGP', metricType: true, routeMap: true },
  { key: 'default-route', en: 'Default Route', zh: '默认路由', metricType: true, always: true, routeMap: false }
])
const RIP_REDIST = redistFields([], [
  { key: 'static', en: 'Static', zh: '静态', routeMap: true },
  { key: 'connected', en: 'Connected', zh: '直连', routeMap: true },
  { key: 'bgp', en: 'BGP', zh: 'BGP', routeMap: true },
  { key: 'ospf', en: 'OSPF', zh: 'OSPF', routeMap: true }
])

const EXTRA_TIMER_SCOPES: Record<string, ClassicTimerField[]> = {
  'devices.entry.network.routing-profile.bgp.auth-profile': [
    timerText('secret', 'Shared Secret', '共享密钥', true)
  ],
  'devices.entry.network.routing-profile.bgp.address-family-profile': [
    ...afiFields(['choice', 'ipv4', 'unicast'], 'IPv4 Unicast', 'IPv4 单播'),
    ...afiFields(['choice', 'ipv4', 'multicast'], 'IPv4 Multicast', 'IPv4 组播'),
    ...afiFields(['choice', 'ipv6', 'unicast'], 'IPv6 Unicast', 'IPv6 单播')
  ],
  'devices.entry.network.routing-profile.bgp.dampening-profile': [
    timerText('description', 'Description', '描述'),
    timerInt('half-life', 'Half-Life (min)', '半衰期（分钟）', '15', false, 1, 65535),
    timerInt('reuse-limit', 'Reuse Limit', '重用阈值', '750', false, 1, 2147483647),
    timerInt('suppress-limit', 'Suppress Limit', '抑制阈值', '2000', false, 1, 2147483647),
    timerInt('max-suppress-limit', 'Max Suppress Limit (min)', '最大抑制时间（分钟）', '60', false, 1, 65535)
  ],
  'devices.entry.network.routing-profile.bgp.redistribution-profile': [...BGP_REDIST_V4, ...BGP_REDIST_V6],
  'devices.entry.network.routing-profile.bgp.filtering-profile': [
    timerText('description', 'Description', '描述'),
    ...bgpFilterFields(['choice', 'ipv4', 'unicast'], 'IPv4 Unicast', 'IPv4 单播'),
    ...bgpFilterFields(['choice', 'ipv4', 'multicast'], 'IPv4 Multicast', 'IPv4 组播'),
    ...bgpFilterFields(['choice', 'ipv6', 'unicast'], 'IPv6 Unicast', 'IPv6 单播')
  ],
  'devices.entry.network.routing-profile.ospf.auth-profile': [
    timerText('choice.password', 'Password', '密码', true)
  ],
  'devices.entry.network.routing-profile.ospf.redistribution-profile': OSPF_REDIST,
  'devices.entry.network.routing-profile.ospfv3.auth-profile': [
    timerText('spi', 'SPI', 'SPI')
  ],
  'devices.entry.network.routing-profile.ospfv3.redistribution-profile': OSPFV3_REDIST,
  'devices.entry.network.routing-profile.rip.auth-profile': [
    timerText('choice.password', 'Password', '密码', true)
  ],
  'devices.entry.network.routing-profile.rip.redistribution-profile': RIP_REDIST,
  'devices.entry.network.routing-profile.multicast.msdp-auth-profile': [
    timerText('secret', 'Shared Secret', '共享密钥', true)
  ],
  'devices.entry.network.routing-profile.multicast.msdp-timer-profile': [
    timerInt('keep-alive-interval', 'Keep-Alive Interval (sec)', 'Keep-Alive 间隔（秒）', '60', false, 1, 65535),
    timerInt('message-timeout', 'Message Timeout (sec)', '消息超时（秒）', '75', false, 1, 65535),
    timerInt('connection-retry-interval', 'Connection Retry Interval (sec)', '连接重试间隔（秒）', '30', false, 1, 65535)
  ]
}

function defaultValues(fields: ClassicTimerField[]): Record<string, string> {
  const values: Record<string, string> = {}
  for (const field of fields) values[field.key] = field.secret ? '' : field.def
  return values
}

function readValues(entry: XmlElement, fields: ClassicTimerField[]): Record<string, string> {
  const values: Record<string, string> = {}
  for (const field of fields) {
    const raw = readTimerLeaf(entry, timerFieldPath(field))
    if (field.kind === 'bool') values[field.key] = raw === 'yes' ? 'yes' : raw === 'no' ? 'no' : (field.def === 'yes' ? 'yes' : 'no')
    else if (field.secret) values[field.key] = ''
    else values[field.key] = raw || field.def
  }
  return values
}

function ClassicTimerPanel({ steps, fields, isEnglish, keyId }: { steps: PathStep[]; fields: ClassicTimerField[]; isEnglish: boolean; keyId: string }): JSX.Element {
  const { offline, notify, confirm } = useApp()
  const baseXPath = useMemo(
    () => `/config${steps.map((step) => `/${step.key}${step.name !== undefined ? `[@name='${step.name}']` : ''}`).join('')}`,
    [steps]
  )
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<ClassicTimerEditor | null>(null)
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
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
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
    return sorted.filter((entry) => [entry.attributes.name ?? '', ...fields.map((field) => readText(entry, field.key))].join(' ').toLowerCase().includes(needle))
  }, [entries, fields, query])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', values: defaultValues(fields), entry: null })
    setDirty(false)
    setFormError('')
  }
  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, values: readValues(entry, fields), entry: cloneElement(entry) })
    setDirty(false)
    setFormError('')
  }
  const copyEntry = (entry: XmlElement): void => {
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 63)
    setEditor({ isNew: true, originalName: '', name, values: readValues(entry, fields), entry: null })
    setDirty(false)
    setFormError('')
  }
  const updateEditor = (patch: Partial<ClassicTimerEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const updateValue = (key: string, value: string): void => {
    setEditor((current) => (current ? { ...current, values: { ...current.values, [key]: value } } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this timer profile will be lost on close.' : '当前定时器配置文件的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a profile name.' : '请输入配置文件名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 63) {
      setFormError(isEnglish ? 'The name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和连字符。')
      return
    }
    const exists = entries.some((entry) => {
      const existingName = entry.attributes.name ?? ''
      if (!editor.isNew && existingName === editor.originalName) return false
      return existingName.toLowerCase() === name.toLowerCase()
    })
    if (exists) {
      setFormError(isEnglish ? `A profile named “${name}” already exists.` : `已存在同名配置文件“${name}”。`)
      return
    }
    for (const field of fields) {
      const value = (editor.values[field.key] ?? '').trim()
      if (field.secret && value === '') continue
      if (field.kind === 'bool') continue
      if (field.kind === 'text' || field.kind === 'password') continue
      if (field.kind === 'enum') {
        if (value !== '' && field.options && !field.options.some((option) => option.value === value)) {
          setFormError(isEnglish ? `${field.en} has an invalid value.` : `${field.zh}取值无效。`)
          return
        }
        continue
      }
      if (value === '' && field.optional) continue
      const min = field.min ?? 0
      const max = field.max ?? 2147483647
      if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
        setFormError(isEnglish ? `${field.en} must be within the allowed range (${min}–${max}).` : `${field.zh}数值超出允许范围（${min}–${max}）。`)
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = editor.isNew ? emptyElement('entry', { name }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
      entry.attributes.name = name
      for (const field of fields) {
        const path = timerFieldPath(field)
        const rawValue = (editor.values[field.key] ?? '').trim()
        if (field.kind === 'bool') setTimerLeaf(entry, path, rawValue === 'yes' ? 'yes' : 'no')
        else if (field.secret && rawValue === '') continue
        else if (field.kind === 'int' || !field.kind) {
          if (rawValue === '') {
            if (field.optional) setTimerLeaf(entry, path, '')
            else setTimerLeaf(entry, path, field.def)
          } else setTimerLeaf(entry, path, rawValue)
        } else setTimerLeaf(entry, path, rawValue)
      }
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `Profile “${name}” created (not yet committed).` : `已创建配置文件“${name}”（尚未提交）。`
        : isEnglish ? `Profile “${name}” saved (not yet committed).` : `已保存配置文件“${name}”（尚未提交）。`, 'success')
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

  const removeEntry = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete Timer Profile' : '删除定时器配置文件',
      message: isEnglish ? `Delete profile “${name}”?` : `确定删除配置文件“${name}”吗？`,
      confirmLabel: isEnglish ? 'Delete Profile' : '删除配置文件',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `Profile “${name}” deleted (not yet committed).` : `已删除配置文件“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const selectedEntries = useMemo(() => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')), [entries, selectedKeys])

  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedEntries.length === 0) return
    const names = selectedEntries.map((entry) => entry.attributes.name ?? '')
    const ok = await confirm({
      title: isEnglish ? 'Delete Timer Profiles' : '删除定时器配置文件',
      message: names.length === 1
        ? isEnglish ? `Delete profile “${names[0]}”?` : `确定删除配置文件“${names[0]}”吗？`
        : isEnglish ? `Delete ${names.length} selected timer profiles?` : `确定删除选中的 ${names.length} 个定时器配置文件吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const name of names) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${names.length} timer profile(s) deleted (not yet committed).` : `已删除 ${names.length} 个定时器配置文件（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 190, render: (entry: XmlElement) => {
      const name = entry.attributes.name ?? ''
      return <button type="button" className="cwui-link" title={name} onClick={(event) => { event.stopPropagation(); openEdit(entry) }}>{name}</button>
    } },
    ...(fields.length > 6 ? fields.slice(0, 6) : fields).map((field) => ({
      key: field.key,
      label: isEnglish ? field.en.toUpperCase() : field.zh,
      width: 150,
      render: (entry: XmlElement) => {
        const value = readValues(entry, fields)[field.key]
        return field.kind === 'bool' ? (value === 'yes' ? (isEnglish ? 'Yes' : '是') : (isEnglish ? 'No' : '否')) : value
      }
    }))
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline || loading },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || selectedEntries.length === 0 },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: () => { if (selectedEntries.length === 1) copyEntry(selectedEntries[0]) }, disabled: offline || selectedEntries.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: () => {
      const header = ['Name', ...fields.map((field) => isEnglish ? field.en : field.zh)]
      const lines = filteredEntries.map((entry) => {
        const values = readValues(entry, fields)
        return [entry.attributes.name ?? '', ...fields.map((field) => values[field.key])].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')
      })
      const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'routing-timer-profiles.csv'
      anchor.click()
      URL.revokeObjectURL(url)
    } }
  ]

  return (
    <div className="cwui-timer-panel">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：定时器配置文件编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load timer profiles: ' : '定时器配置文件读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={filteredEntries.length} isEnglish={isEnglish} />
      </div>
      <CwGrid groups={[{ columns }]} rows={filteredEntries} rowKey={(entry) => entry.attributes.name ?? ''} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={editor.isNew ? (isEnglish ? 'Add Timer Profile' : '新建定时器配置文件') : (isEnglish ? 'Edit Timer Profile' : '编辑定时器配置文件')}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
          width={600}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Profile Name' : '配置文件名称'}>
              <input id={`cw-${keyId}-name`} className="cwui-input" value={editor.name} autoFocus={editor.isNew} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" placeholder={isEnglish ? 'for example OSPF-TIMER' : '例如 OSPF-TIMER'} onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            {fields.map((field) => {
              const fieldId = `cw-${keyId}-${field.key.replace(/[^a-z0-9]+/gi, '-')}`
              if (field.kind === 'bool') {
                return (
                  <CwFormRow key={field.key} label="">
                    <label className="cwui-check"><input id={fieldId} type="checkbox" checked={editor.values[field.key] === 'yes'} onChange={(event) => updateValue(field.key, event.target.checked ? 'yes' : 'no')} /><span>{isEnglish ? field.en : field.zh}</span></label>
                  </CwFormRow>
                )
              }
              if (field.kind === 'enum') {
                return (
                  <CwFormRow key={field.key} label={isEnglish ? field.en : field.zh}>
                    <select id={fieldId} className="cwui-select" value={editor.values[field.key] ?? field.def} onChange={(event) => updateValue(field.key, event.target.value)}>
                      {field.options?.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.en : option.zh}</option>)}
                    </select>
                  </CwFormRow>
                )
              }
              if (field.kind === 'text' || field.kind === 'password') {
                const hasExistingSecret = Boolean(field.secret && editor.entry && readTimerLeaf(editor.entry, timerFieldPath(field)))
                return (
                  <CwFormRow key={field.key} label={isEnglish ? field.en : field.zh}>
                    <input
                      id={fieldId}
                      className="cwui-input"
                      type={field.kind === 'password' ? 'password' : 'text'}
                      value={editor.values[field.key] ?? ''}
                      maxLength={1023}
                      spellCheck={false}
                      autoComplete={field.kind === 'password' ? 'new-password' : 'off'}
                      placeholder={hasExistingSecret ? (isEnglish ? 'Set; leave blank to keep current value' : '已设置；留空保持当前值') : undefined}
                      onChange={(event) => updateValue(field.key, event.target.value)}
                    />
                  </CwFormRow>
                )
              }
              return (
                <CwFormRow key={field.key} label={isEnglish ? field.en : field.zh}>
                  <input id={fieldId} className="cwui-input" value={editor.values[field.key] ?? ''} inputMode="numeric" aria-label={field.key} placeholder={field.optional ? (isEnglish ? 'Optional' : '可选') : undefined} onChange={(event) => updateValue(field.key, event.target.value.replace(/[^\d]/g, ''))} />
                  <div className="cwui-form-note">{field.min ?? 0}–{field.max ?? 2147483647}{field.def ? (isEnglish ? `; default ${field.def}.` : `，默认 ${field.def}。`) : ''}</div>
                </CwFormRow>
              )
            })}
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}

export function ClassicRoutingTimerProfilesPage({ pageId }: { pageId: string }): JSX.Element {
  const { language } = useApp()
  const isEnglish = language === 'en'
  const vsys = 'vsys1'
  const page = useMemo(() => findWebUiPage(pageId), [pageId])
  const config = PAGE_CONFIG[pageId]
  const scopes = useMemo(() => {
    if (!page?.scopes) return []
    return page.scopes.map((scope) => ({
      label: language === 'en' ? scope.label : scope.labelZh || scope.label,
      schema: scope.schema,
      steps: schemaPathToSteps(scope.schema, vsys),
      fields: config?.timerScopes[scope.schema] ?? EXTRA_TIMER_SCOPES[scope.schema]
    }))
  }, [config, language, page, vsys])
  const [selected, setSelected] = useState(0)
  useEffect(() => {
    setSelected(0)
  }, [pageId])
  const active = scopes[Math.min(selected, Math.max(scopes.length - 1, 0))]
  if (!page || !config || !active) {
    return <div className="cwui-page"><div className="cwui-banner cwui-banner-error">{isEnglish ? `Unsupported page: ${pageId}` : `不支持的页面：${pageId}`}</div></div>
  }
  return (
    <div className="cwui-page cwui-routing-timer-page">
      <CwPageTabs items={scopes.map((scope, index) => ({ key: String(index), label: scope.label }))} active={String(selected)} onChange={(key) => setSelected(Number(key))} />
      {active.fields && active.steps ? (
        <ClassicTimerPanel key={`${pageId}:${active.schema}`} steps={active.steps} fields={active.fields} isEnglish={isEnglish} keyId={active.schema.replace(/[^a-z0-9]+/gi, '-')} />
      ) : (
        <div className="cwui-banner cwui-banner-error">{isEnglish ? 'This tab has no dedicated field definition yet.' : '该页签尚未配置专用字段定义。'}</div>
      )}
    </div>
  )
}
