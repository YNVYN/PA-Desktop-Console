import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, FileDown, X } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  emptyElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { useSharedLogForwardingProfiles } from '../lib/logForwardingProfiles'
import { useZoneProtectionProfiles } from '../lib/zoneProtectionProfiles'
import { messageOf, unwrap } from '../lib/api'
import {
  ZONE_TYPES,
  applyZoneEditor,
  childOf,
  interfaceEntries,
  readMembers,
  readText,
  readZoneType,
  type InterfaceOption,
  type ZoneEditor,
  type ZoneType
} from './ZonesPage'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
type ZoneExtras = {
  zoneProtectionProfile: string
  packetBufferProtection: boolean
  headerInspection: boolean
  logSetting: string
  preNatUserId: boolean
  preNatDeviceId: boolean
  preNatSourceLookup: boolean
  preNatOriginalIdDownstream: boolean
  preservePreNatUserInfo: boolean
  userAclInclude: string[]
  userAclExclude: string[]
  deviceAclInclude: string[]
  deviceAclExclude: string[]
}
type ZoneFullEditor = ZoneEditor & ZoneExtras

const ZONE_TYPE_LABELS: Record<ZoneType, string> = {
  layer3: 'Layer3',
  layer2: 'Layer2',
  'virtual-wire': 'Virtual Wire',
  tap: 'Tap',
  tunnel: 'Tunnel',
  external: 'External'
}

function readBool(parent: XmlElement | null | undefined, tag: string): boolean {
  return readText(parent, tag) === 'yes'
}
function readMembersList(parent: XmlElement | null | undefined, tag: string): string[] {
  return (childOf(parent, tag)?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
}
function readExtras(entry: XmlElement | null): ZoneExtras {
  const network = entry ? childOf(entry, 'network') : null
  const prenat = network ? childOf(network, 'prenat-identification') : null
  return {
    zoneProtectionProfile: readText(network, 'zone-protection-profile'),
    packetBufferProtection: network ? readText(network, 'enable-packet-buffer-protection') !== 'no' : true,
    headerInspection: readBool(network, 'net-inspection'),
    logSetting: readText(network, 'log-setting'),
    preNatUserId: readBool(prenat, 'enable-prenat-user-identification'),
    preNatDeviceId: readBool(prenat, 'enable-prenat-device-identification'),
    preNatSourceLookup: readBool(prenat, 'enable-prenat-source-policy-lookup'),
    preNatOriginalIdDownstream: readBool(prenat, 'enable-prenat-source-ip-downstream'),
    preservePreNatUserInfo: readBool(network, 'enable-preserve-prenat-user-info'),
    userAclInclude: readMembersList(childOf(entry, 'user-acl'), 'include-list'),
    userAclExclude: readMembersList(childOf(entry, 'user-acl'), 'exclude-list'),
    deviceAclInclude: readMembersList(childOf(entry, 'device-acl'), 'include-list'),
    deviceAclExclude: readMembersList(childOf(entry, 'device-acl'), 'exclude-list')
  }
}
function removeTag(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}
function setText(parent: XmlElement, tag: string, value: string): void {
  removeTag(parent, tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}
function setBool(parent: XmlElement, tag: string, value: boolean): void {
  removeTag(parent, tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = 'yes'
  parent.children.push(node)
}
function setExplicitBool(parent: XmlElement, tag: string, value: boolean): void {
  removeTag(parent, tag)
  const node = emptyElement(tag)
  node.text = value ? 'yes' : 'no'
  parent.children.push(node)
}
function setMemberList(parent: XmlElement, tag: string, values: string[]): void {
  removeTag(parent, tag)
  const clean = values.map((value) => value.trim()).filter(Boolean)
  if (clean.length === 0) return
  const node = emptyElement(tag)
  for (const value of clean) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  parent.children.push(node)
}
function setAcl(entry: XmlElement, tag: 'user-acl' | 'device-acl', include: string[], exclude: string[]): void {
  removeTag(entry, tag)
  if (include.length === 0 && exclude.length === 0) return
  const node = emptyElement(tag)
  setMemberList(node, 'include-list', include)
  setMemberList(node, 'exclude-list', exclude)
  entry.children.push(node)
}
function applyExtras(entry: XmlElement, extras: ZoneExtras): void {
  let network = childOf(entry, 'network')
  if (!network) {
    network = emptyElement('network')
    entry.children.push(network)
  }
  setText(network, 'zone-protection-profile', extras.zoneProtectionProfile.trim())
  setExplicitBool(network, 'enable-packet-buffer-protection', extras.packetBufferProtection)
  setBool(network, 'net-inspection', extras.headerInspection)
  setBool(network, 'enable-preserve-prenat-user-info', extras.preservePreNatUserInfo)
  setText(network, 'log-setting', extras.logSetting.trim())
  removeTag(network, 'prenat-identification')
  if (extras.preNatUserId || extras.preNatDeviceId || extras.preNatSourceLookup || extras.preNatOriginalIdDownstream) {
    const prenat = emptyElement('prenat-identification')
    setBool(prenat, 'enable-prenat-user-identification', extras.preNatUserId)
    setBool(prenat, 'enable-prenat-device-identification', extras.preNatDeviceId)
    setBool(prenat, 'enable-prenat-source-policy-lookup', extras.preNatSourceLookup)
    setBool(prenat, 'enable-prenat-source-ip-downstream', extras.preNatOriginalIdDownstream)
    network.children.push(prenat)
  }
  setAcl(entry, 'user-acl', extras.userAclInclude, extras.userAclExclude)
  setAcl(entry, 'device-acl', extras.deviceAclInclude, extras.deviceAclExclude)
}

function ListEditor({ id, label, values, onChange, isEnglish, help }: {
  id: string
  label: string
  values: string[]
  onChange: (values: string[]) => void
  isEnglish: boolean
  help?: string
}): JSX.Element {
  const [input, setInput] = useState('')
  const add = (): void => {
    const value = input.trim()
    if (!value || values.includes(value)) return
    onChange([...values, value])
    setInput('')
  }
  return (
    <div className="cwui-acl-field">
      <div className="cwui-acl-label">{label}</div>
      <div className="cwui-acl-box">
        {values.length === 0 ? <div className="cwui-acl-empty">{isEnglish ? 'No entries' : '暂无条目'}</div> : (
          <ul>
            {values.map((value) => (
              <li key={value}><span title={value}>{value}</span><button type="button" className="cwui-list-remove" aria-label={isEnglish ? `Remove ${value}` : `移除 ${value}`} onClick={() => onChange(values.filter((item) => item !== value))}><X size={11} /></button></li>
            ))}
          </ul>
        )}
      </div>
      <div className="cwui-acl-add">
        <input id={`${id}-input`} className="cwui-input" value={input} placeholder={isEnglish ? 'Address, subnet or address group' : '地址、子网或地址对象组'} spellCheck={false} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); add() } }} onChange={(event) => setInput(event.target.value)} />
        <button id={`${id}-add`} type="button" className="cwui-btn" onClick={add} disabled={!input.trim()}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
      </div>
      {help ? <div className="cwui-acl-help">{help}</div> : null}
    </div>
  )
}

export function ClassicZonesPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const logForwardingProfiles = useSharedLogForwardingProfiles()
  const zoneProtectionProfiles = useZoneProtectionProfiles()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'zone' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/zone`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<InterfaceOption[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<ZoneFullEditor | null>(null)
  const [newMember, setNewMember] = useState('')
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
        const [result, ifaceResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/interface` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const ifaceSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }]
        const ifaceTree = parseConfigResponse(ifaceResult.raw, ifaceSteps)
        setInterfaces(ifaceTree ? interfaceEntries(ifaceTree) : [])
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
      const type = readZoneType(entry)
      const members = readMembers(entry, type)
      const extras = readExtras(entry)
      return {
        entry, name, type, members, extras,
        userId: readText(entry, 'enable-user-identification') === 'yes',
        deviceId: readText(entry, 'enable-device-identification') === 'yes'
      }
    }).filter(({ name, type, members, userId, deviceId, extras }) => {
      if (!needle) return true
      return [name, ZONE_TYPE_LABELS[type], members.join(' '), userId ? 'user-id' : '', deviceId ? 'device-id' : '', extras.userAclInclude.join(' '), extras.deviceAclInclude.join(' ')].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])
  const selectedEntries = useMemo(() => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')), [entries, selectedKeys])
  const hasSelection = selectedEntries.length > 0

  const allNames = useMemo(() => interfaces.map((item) => item.name), [interfaces])
  const eligibleInterfaces = useMemo(() => editor ? interfaces.filter((item) => item.eligibleFor.includes(editor.type)) : [], [editor, interfaces])
  const memberOptions = useMemo(() => eligibleInterfaces.filter((item) => !(editor?.members ?? []).includes(item.name)), [eligibleInterfaces, editor?.members])

  const openCreate = (): void => {
    setEditor({
      isNew: true, originalName: '', name: '', type: 'layer3', members: [], userId: false, deviceId: false, entry: null, allMembers: allNames,
      zoneProtectionProfile: '', packetBufferProtection: true, headerInspection: false, logSetting: '',
      preNatUserId: false, preNatDeviceId: false, preNatSourceLookup: false, preNatOriginalIdDownstream: false, preservePreNatUserInfo: false,
      userAclInclude: [], userAclExclude: [], deviceAclInclude: [], deviceAclExclude: []
    })
    setNewMember('')
    setFormError('')
    setDirty(false)
  }
  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    const type = readZoneType(entry)
    setEditor({
      isNew: false, originalName: name, name, type, members: readMembers(entry, type),
      userId: readText(entry, 'enable-user-identification') === 'yes', deviceId: readText(entry, 'enable-device-identification') === 'yes',
      entry: cloneElement(entry), allMembers: allNames, ...readExtras(entry)
    })
    setNewMember('')
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<ZoneFullEditor>): void => {
    setEditor((current) => {
      if (!current) return current
      const next = { ...current, ...patch }
      if (patch.type && patch.type !== current.type) {
        const eligible = new Set(interfaces.filter((item) => item.eligibleFor.includes(patch.type as ZoneType)).map((item) => item.name))
        next.members = current.members.filter((name) => eligible.has(name))
      }
      return next
    })
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this zone will be lost on close.' : '当前安全域的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const addMember = (): void => {
    if (!editor || !newMember) return
    updateEditor({ members: [...editor.members, newMember] })
    setNewMember('')
  }
  const removeMember = (name: string): void => {
    if (!editor) return
    updateEditor({ members: editor.members.filter((item) => item !== name) })
  }

  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a zone name.' : '请输入安全域名称。')
      return
    }
    if (!/^[A-Za-z][A-Za-z0-9._-]*$/.test(name) || name.length > 31) {
      setFormError(isEnglish ? 'Zone name must start with a letter, contain up to 31 letters, numbers, dots, underscores or hyphens.' : '安全域名称需以字母开头，最多 31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A zone with this name already exists.' : '已存在同名安全域。')
      return
    }
    const eligible = new Set(eligibleInterfaces.map((item) => item.name))
    if (editor.members.some((member) => !eligible.has(member))) {
      setFormError(isEnglish ? 'One or more members are not eligible for the selected zone type.' : '部分成员接口不适用于当前安全域类型。')
      return
    }
    const allLists = [...editor.userAclInclude, ...editor.userAclExclude, ...editor.deviceAclInclude, ...editor.deviceAclExclude]
    if (allLists.some((value) => value.length > 63)) {
      setFormError(isEnglish ? 'ACL entries can be up to 63 characters.' : 'ACL 条目最多 63 个字符。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const applied = applyZoneEditor({ ...editor, name })
      applyExtras(applied, editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(applied) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(applied) }))
      notify(editor.isNew
        ? isEnglish ? `Zone “${name}” created (not yet committed).` : `已创建安全域“${name}”（尚未提交）。`
        : isEnglish ? `Zone “${name}” saved (not yet committed).` : `已保存安全域“${name}”（尚未提交）。`, 'success')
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
      title: isEnglish ? 'Delete Zone' : '删除安全域',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete zone “${selectedEntries[0].attributes.name ?? ''}”?` : `确定删除安全域“${selectedEntries[0].attributes.name ?? ''}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected zones?` : `确定删除选中的 ${selectedEntries.length} 个安全域吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} zone(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个安全域（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Type', 'Interfaces', 'User-ID', 'User Include', 'User Exclude', 'Device-ID', 'Device Include', 'Device Exclude', 'Pre-NAT User-ID', 'Pre-NAT Device-ID', 'Pre-NAT Source Lookup', 'Pre-NAT Original ID Downstream']
    const lines = rows.map(({ name, type, members, userId, deviceId, extras }) => [name, ZONE_TYPE_LABELS[type], members.join('; '), userId ? 'yes' : 'no', extras.userAclInclude.join('; '), extras.userAclExclude.join('; '), deviceId ? 'yes' : 'no', extras.deviceAclInclude.join('; '), extras.deviceAclExclude.join('; '), extras.preNatUserId ? 'yes' : 'no', extras.preNatDeviceId ? 'yes' : 'no', extras.preNatSourceLookup ? 'yes' : 'no', extras.preNatOriginalIdDownstream ? 'yes' : 'no'].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'zones.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const yes = isEnglish ? 'Yes' : '是'
  const no = isEnglish ? 'No' : '否'
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 73, render: ({ entry, name }: (typeof rows)[number]) => <button type="button" className="cwui-link" title={name} onClick={(event) => { event.stopPropagation(); openEdit(entry) }}>{name}</button> },
    { key: 'type', label: isEnglish ? 'TYPE' : '类型', width: 73, render: ({ type }: (typeof rows)[number]) => ZONE_TYPE_LABELS[type] },
    { key: 'members', label: isEnglish ? 'INTERFACES / VIRTUAL SYSTEMS' : '接口 / 虚拟系统', width: 73, render: ({ members }: (typeof rows)[number]) => members.join(', ') || '—' },
    { key: 'zp', label: isEnglish ? 'ZONE PROTECTION PROFILE' : '区域保护配置', width: 73, render: ({ extras }: (typeof rows)[number]) => extras.zoneProtectionProfile || '—' },
    { key: 'header', label: isEnglish ? 'ENABLE HEADER INSPECTION' : '启用头部检查', width: 73, render: ({ extras }: (typeof rows)[number]) => extras.headerInspection ? yes : no },
    { key: 'packet', label: isEnglish ? 'PACKET BUFFER PROTECTION' : '数据包缓冲保护', width: 73, render: ({ extras }: (typeof rows)[number]) => extras.packetBufferProtection ? yes : no },
    { key: 'log', label: isEnglish ? 'LOG SETTING' : '日志设置', width: 73, render: ({ extras }: (typeof rows)[number]) => extras.logSetting || '—' }
  ]
  const userIdColumns = [
    { key: 'uid', label: isEnglish ? 'ENABLED' : '启用', width: 73, render: ({ userId }: (typeof rows)[number]) => userId ? yes : no },
    { key: 'uinc', label: isEnglish ? 'INCLUDED NETWORKS' : '包含网络', width: 73, render: ({ extras }: (typeof rows)[number]) => extras.userAclInclude.join(', ') || '—' },
    { key: 'uexc', label: isEnglish ? 'EXCLUDED NETWORKS' : '排除网络', width: 73, render: ({ extras }: (typeof rows)[number]) => extras.userAclExclude.join(', ') || '—' }
  ]
  const deviceIdColumns = [
    { key: 'did', label: isEnglish ? 'ENABLED' : '启用', width: 73, render: ({ deviceId }: (typeof rows)[number]) => deviceId ? yes : no },
    { key: 'dinc', label: isEnglish ? 'INCLUDED NETWORKS' : '包含网络', width: 73, render: ({ extras }: (typeof rows)[number]) => extras.deviceAclInclude.join(', ') || '—' },
    { key: 'dexc', label: isEnglish ? 'EXCLUDED NETWORKS' : '排除网络', width: 73, render: ({ extras }: (typeof rows)[number]) => extras.deviceAclExclude.join(', ') || '—' }
  ]
  const preNatColumns = [
    { key: 'pnu', label: 'USER-ID', width: 73, render: ({ extras }: (typeof rows)[number]) => extras.preNatUserId ? yes : no },
    { key: 'pnd', label: 'DEVICE-ID', width: 73, render: ({ extras }: (typeof rows)[number]) => extras.preNatDeviceId ? yes : no },
    { key: 'pns', label: isEnglish ? 'SOURCE LOOKUP' : '源查找', width: 73, render: ({ extras }: (typeof rows)[number]) => extras.preNatSourceLookup ? yes : no },
    { key: 'pno', label: isEnglish ? 'ORIGINAL ID DOWNSTREAM' : '原始 ID 下游', width: 73, render: ({ extras }: (typeof rows)[number]) => extras.preNatOriginalIdDownstream ? yes : no }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-zones-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：安全域编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load zones: ' : '安全域读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid
        groups={[
          { columns },
          { label: 'User-ID', columns: userIdColumns },
          { label: 'Device-ID', columns: deviceIdColumns },
          { label: isEnglish ? 'Pre-NAT Identification' : 'Pre-NAT 识别', columns: preNatColumns }
        ]}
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
          title={isEnglish ? 'Zone' : '安全域'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={800}
        >
          <div className="cwui-zone-dialog">
            <div className="cwui-zone-layout">
              <div className="cwui-zone-left">
                <CwFormRow label={isEnglish ? 'Name' : '名称'}>
                  <input id="cw-zone-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Log Forwarding' : '日志转发'}>
                  <select id="cw-zone-log" className="cwui-select" value={editor.logSetting} onChange={(event) => updateEditor({ logSetting: event.target.value })}>
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    {[...new Set([...(editor.logSetting ? [editor.logSetting] : []), ...logForwardingProfiles])]
                      .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
                      .map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Type' : '类型'}>
                  <select id="cw-zone-type" className="cwui-select" value={editor.type} onChange={(event) => updateEditor({ type: event.target.value as ZoneType })}>
                    {ZONE_TYPES.filter((item) => item.id !== 'external' || editor.type === 'external').map((item) => <option key={item.id} value={item.id}>{ZONE_TYPE_LABELS[item.id]}</option>)}
                  </select>
                </CwFormRow>
                <div className="cwui-zone-section">
                  <div className="cwui-zone-section-title">{isEnglish ? 'INTERFACES' : '接口'}</div>
                  <div className="cwui-zone-member-list">
                    {editor.members.length === 0 ? <div className="cwui-acl-empty">{isEnglish ? 'No interfaces' : '暂无接口'}</div> : editor.members.map((name) => (
                      <div key={name} className="cwui-zone-member-row"><span>{name}</span><button type="button" className="cwui-list-remove" aria-label={isEnglish ? `Remove ${name}` : `移除 ${name}`} onClick={() => removeMember(name)}><X size={11} /></button></div>
                    ))}
                  </div>
                  <div className="cwui-acl-add">
                    <select id="cw-zone-member-add" className="cwui-select" value={newMember} onChange={(event) => setNewMember(event.target.value)}>
                      <option value="">{isEnglish ? 'Select interface' : '选择接口'}</option>
                      {memberOptions.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
                    </select>
                    <button id="cw-zone-member-add-btn" type="button" className="cwui-btn" onClick={addMember} disabled={!newMember}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
                  </div>
                </div>
                <fieldset className="cwui-fieldset">
                  <legend>{isEnglish ? 'Zone Protection' : '区域保护'}</legend>
                  <CwFormRow label={isEnglish ? 'Zone Protection Profile' : '区域保护配置'}>
                    <select id="cw-zone-protection-profile" className="cwui-select" value={editor.zoneProtectionProfile} onChange={(event) => updateEditor({ zoneProtectionProfile: event.target.value })}>
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {[...new Set([...(editor.zoneProtectionProfile ? [editor.zoneProtectionProfile] : []), ...zoneProtectionProfiles])]
                        .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
                        .map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                  </CwFormRow>
                  <CwFormRow label="">
                    <label className="cwui-check"><input id="cw-zone-packet-buffer" type="checkbox" checked={editor.packetBufferProtection} onChange={(event) => updateEditor({ packetBufferProtection: event.target.checked })} /><span>{isEnglish ? 'Enable Packet Buffer Protection' : '启用数据包缓冲保护'}</span></label>
                  </CwFormRow>
                  <CwFormRow label="">
                    <label className="cwui-check"><input id="cw-zone-header-inspection" type="checkbox" checked={editor.headerInspection} onChange={(event) => updateEditor({ headerInspection: event.target.checked })} /><span>{isEnglish ? 'Enable L3 & L4 Header Inspection' : '启用 L3 与 L4 头部检查'}</span></label>
                  </CwFormRow>
                </fieldset>
                <fieldset className="cwui-fieldset">
                  <legend>{isEnglish ? 'Pre-NAT Identification' : 'Pre-NAT 识别'}</legend>
                  <div className="cwui-check-grid">
                    <label className="cwui-check"><input id="cw-zone-prenat-user" type="checkbox" checked={editor.preNatUserId} onChange={(event) => updateEditor({ preNatUserId: event.target.checked })} /><span>User-ID</span></label>
                    <label className="cwui-check"><input id="cw-zone-prenat-device" type="checkbox" checked={editor.preNatDeviceId} onChange={(event) => updateEditor({ preNatDeviceId: event.target.checked })} /><span>Device-ID</span></label>
                    <label className="cwui-check"><input id="cw-zone-prenat-source" type="checkbox" checked={editor.preNatSourceLookup} onChange={(event) => updateEditor({ preNatSourceLookup: event.target.checked })} /><span>{isEnglish ? 'Source Lookup' : '源查找'}</span></label>
                    <label className="cwui-check"><input id="cw-zone-prenat-original" type="checkbox" checked={editor.preNatOriginalIdDownstream} onChange={(event) => updateEditor({ preNatOriginalIdDownstream: event.target.checked })} /><span>{isEnglish ? 'Enable Original ID Downstream' : '启用原始 ID 下游'}</span></label>
                    <label className="cwui-check"><input id="cw-zone-preserve-prenat-user-info" type="checkbox" checked={editor.preservePreNatUserInfo} onChange={(event) => updateEditor({ preservePreNatUserInfo: event.target.checked })} /><span>{isEnglish ? 'Enable Preserve Prenat User Info' : '启用保留 Prenat 用户信息'}</span></label>
                  </div>
                  <div className="cwui-acl-help">{isEnglish ? 'Select these options to apply policies based on identification and source established on upstream Security Processing Nodes.' : '选择这些选项可基于上游安全处理节点建立的识别与源信息应用策略。'}</div>
                </fieldset>
              </div>
              <div className="cwui-zone-right">
                <fieldset className="cwui-fieldset cwui-acl-fieldset">
                  <legend>{isEnglish ? 'User Identification ACL' : '用户识别 ACL'}</legend>
                  <CwFormRow label="">
                    <label className="cwui-check"><input id="cw-zone-user-id" type="checkbox" checked={editor.userId} onChange={(event) => updateEditor({ userId: event.target.checked })} /><span>{isEnglish ? 'Enable User Identification' : '启用用户识别'}</span></label>
                  </CwFormRow>
                  <ListEditor id="cw-zone-user-include" label={isEnglish ? 'INCLUDE LIST' : '包含列表'} values={editor.userAclInclude} onChange={(values) => updateEditor({ userAclInclude: values })} isEnglish={isEnglish} />
                  <ListEditor id="cw-zone-user-exclude" label={isEnglish ? 'EXCLUDE LIST' : '排除列表'} values={editor.userAclExclude} onChange={(values) => updateEditor({ userAclExclude: values })} isEnglish={isEnglish} />
                  <div className="cwui-acl-help">{isEnglish ? 'Users from these addresses/subnets will be identified.' : '来自这些地址或子网的用户会被识别。'}</div>
                </fieldset>
                <fieldset className="cwui-fieldset cwui-acl-fieldset">
                  <legend>{isEnglish ? 'Device-ID ACL' : '设备识别 ACL'}</legend>
                  <CwFormRow label="">
                    <label className="cwui-check"><input id="cw-zone-device-id" type="checkbox" checked={editor.deviceId} onChange={(event) => updateEditor({ deviceId: event.target.checked })} /><span>{isEnglish ? 'Enable Device Identification' : '启用设备识别'}</span></label>
                  </CwFormRow>
                  <ListEditor id="cw-zone-device-include" label={isEnglish ? 'INCLUDE LIST' : '包含列表'} values={editor.deviceAclInclude} onChange={(values) => updateEditor({ deviceAclInclude: values })} isEnglish={isEnglish} />
                  <ListEditor id="cw-zone-device-exclude" label={isEnglish ? 'EXCLUDE LIST' : '排除列表'} values={editor.deviceAclExclude} onChange={(values) => updateEditor({ deviceAclExclude: values })} isEnglish={isEnglish} />
                  <div className="cwui-acl-help">{isEnglish ? 'Devices from these addresses/subnets will be identified.' : '来自这些地址或子网的设备会被识别。'}</div>
                </fieldset>
              </div>
            </div>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
