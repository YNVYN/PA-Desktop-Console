import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileDown, Gauge, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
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
import { usePagedList } from '../lib/use-paged-list'
import {
  Badge,
  Button,
  Checkbox,
  DatalistInput,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './QosPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const MAX_NAME = 31
const MAX_BANDWIDTH = 16000
const REGULAR_GROUP_NAME = 'regular-traffic-group'
const TUNNEL_GROUP_NAME = 'tunnel-traffic-group'

type QosGroupRow = {
  key: string
  name: string
  profile: string
  sourceInterface: string
  sourceSubnet: string
  entry: XmlElement | null
}

type QosTunnelGroupRow = {
  key: string
  name: string
  profile: string
  entry: XmlElement | null
}

type QosRow = {
  entry: XmlElement
  name: string
  enabled: boolean
  egressMax: string
  clearTextProfile: string
  tunnelProfile: string
  guaranteed: string
  maximum: string
  regularGroups: QosGroupRow[]
  tunnelGuaranteed: string
  tunnelMaximum: string
  tunnelGroups: QosTunnelGroupRow[]
}

type QosEditor = {
  isNew: boolean
  originalName: string
  entry: XmlElement | null
  name: string
  enabled: boolean
  egressMax: string
  clearTextProfile: string
  tunnelProfile: string
  guaranteed: string
  maximum: string
  regularGroups: QosGroupRow[]
  tunnelGuaranteed: string
  tunnelMaximum: string
  tunnelGroups: QosTunnelGroupRow[]
}

type QosTab = 'physical' | 'clear' | 'tunnel'

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function setLeaf(parent: XmlElement, tag: string, value: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  const trimmed = value.trim()
  if (trimmed) {
    const node = emptyElement(tag)
    node.text = trimmed
    parent.children.push(node)
  }
}

function ensureChild(parent: XmlElement, tag: string): XmlElement {
  const existing = childOf(parent, tag)
  if (existing) return existing
  const child = emptyElement(tag)
  parent.children.push(child)
  return child
}

function removeChild(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function replaceChild(parent: XmlElement, tag: string, node: XmlElement | null): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  if (node) parent.children.push(node)
}

function escapePredicate(value: string): string {
  return value.replace(/'/g, '&apos;')
}

function readAddressMember(match: XmlElement | null): string {
  const local = childOf(match, 'local-address')
  const address = childOf(local, 'address')
  if (!address) return ''
  const member = childOf(address, 'member')
  return (member?.text || member?.attributes.name || address.text || '').trim()
}

function readGroups(traffic: XmlElement | null, groupName: string): XmlElement[] {
  const groups = childOf(traffic, 'groups')
  const entry = (groups?.children ?? []).find(
    (child) => child.tag === 'entry' && child.attributes.name === groupName
  )
  return (childOf(entry, 'members')?.children ?? []).filter((child) => child.tag === 'entry')
}

function readRow(entry: XmlElement): QosRow {
  const regular = childOf(entry, 'regular-traffic')
  const tunnel = childOf(entry, 'tunnel-traffic')
  const regularBandwidth = childOf(regular, 'bandwidth')
  const tunnelBandwidth = childOf(tunnel, 'bandwidth')
  return {
    entry,
    name: entry.attributes.name ?? '',
    enabled: readText(entry, 'enabled', 'yes') !== 'no',
    egressMax: readText(childOf(entry, 'interface-bandwidth'), 'egress-max', '0'),
    clearTextProfile: readText(childOf(regular, 'default-group'), 'qos-profile'),
    tunnelProfile: readText(childOf(tunnel, 'default-group'), 'per-tunnel-qos-profile'),
    guaranteed: readText(regularBandwidth, 'egress-guaranteed', '0'),
    maximum: readText(regularBandwidth, 'egress-max', '0'),
    regularGroups: readGroups(regular, REGULAR_GROUP_NAME).map((member, index) => ({
      key: `regular-${index}-${member.attributes.name ?? ''}`,
      name: member.attributes.name ?? '',
      profile: readText(member, 'qos-profile'),
      sourceInterface: readText(childOf(childOf(member, 'match'), 'local-address'), 'interface'),
      sourceSubnet: readAddressMember(childOf(member, 'match')),
      entry: cloneElement(member)
    })),
    tunnelGuaranteed: readText(tunnelBandwidth, 'egress-guaranteed', '0'),
    tunnelMaximum: readText(tunnelBandwidth, 'egress-max', '0'),
    tunnelGroups: readGroups(tunnel, TUNNEL_GROUP_NAME).map((member, index) => ({
      key: `tunnel-${index}-${member.attributes.name ?? ''}`,
      name: member.attributes.name ?? '',
      profile: readText(member, 'qos-profile'),
      entry: cloneElement(member)
    }))
  }
}

function toEditor(row: QosRow): QosEditor {
  return {
    ...row,
    isNew: false,
    originalName: row.name,
    entry: cloneElement(row.entry),
    regularGroups: row.regularGroups.map((group) => ({
      ...group,
      entry: group.entry ? cloneElement(group.entry) : null
    })),
    tunnelGroups: row.tunnelGroups.map((group) => ({
      ...group,
      entry: group.entry ? cloneElement(group.entry) : null
    }))
  }
}

function applyQosEditor(editor: QosEditor): XmlElement {
  const name = editor.name.trim()
  const updated = editor.entry
    ? cloneElement(editor.entry)
    : emptyElement('entry', { name: editor.originalName || name })
  updated.attributes.name = name
  setLeaf(updated, 'enabled', editor.enabled ? 'yes' : 'no')

  if (editor.egressMax.trim()) {
    const bandwidth = childOf(updated, 'interface-bandwidth')
    const node = bandwidth ? cloneElement(bandwidth) : emptyElement('interface-bandwidth')
    setLeaf(node, 'egress-max', editor.egressMax.trim())
    replaceChild(updated, 'interface-bandwidth', node)
  } else {
    const bandwidth = childOf(updated, 'interface-bandwidth')
    if (bandwidth) {
      const node = cloneElement(bandwidth)
      setLeaf(node, 'egress-max', '')
      replaceChild(updated, 'interface-bandwidth', node.children.length > 0 ? node : null)
    }
  }

  const updateTraffic = (
    tag: 'regular-traffic' | 'tunnel-traffic',
    profileTag: 'qos-profile' | 'per-tunnel-qos-profile',
    profile: string,
    guaranteed: string,
    maximum: string,
    groupName: string,
    rows: Array<QosGroupRow | QosTunnelGroupRow>,
    kind: 'regular' | 'tunnel'
  ): void => {
    const existing = childOf(updated, tag)
    if (
      !existing &&
      !profile.trim() &&
      !guaranteed.trim() &&
      !maximum.trim() &&
      rows.every((row) => !row.name.trim())
    ) {
      return
    }
    const traffic = existing ? cloneElement(existing) : emptyElement(tag)

    if (profile.trim()) {
      const defaultGroup = ensureChild(traffic, 'default-group')
      setLeaf(defaultGroup, profileTag, profile.trim())
    } else {
      const defaultGroup = childOf(traffic, 'default-group')
      if (defaultGroup) {
        setLeaf(defaultGroup, profileTag, '')
        if (defaultGroup.children.length === 0) removeChild(traffic, 'default-group')
      }
    }

    if (guaranteed.trim() || maximum.trim()) {
      const bandwidth = ensureChild(traffic, 'bandwidth')
      setLeaf(bandwidth, 'egress-guaranteed', guaranteed.trim())
      setLeaf(bandwidth, 'egress-max', maximum.trim())
      if (bandwidth.children.length === 0) removeChild(traffic, 'bandwidth')
    } else {
      const bandwidth = childOf(traffic, 'bandwidth')
      if (bandwidth) {
        setLeaf(bandwidth, 'egress-guaranteed', '')
        setLeaf(bandwidth, 'egress-max', '')
        if (bandwidth.children.length === 0) removeChild(traffic, 'bandwidth')
      }
    }

    const existingGroups = childOf(traffic, 'groups')
    const groupChildren = existingGroups?.children ?? []
    const nonEntries = groupChildren.filter((child) => child.tag !== 'entry')
    const groupEntries = groupChildren.filter((child) => child.tag === 'entry')
    const targetGroup = groupEntries.find((child) => child.attributes.name === groupName) ?? null
    const otherGroups = groupEntries.filter((child) => child !== targetGroup)

    const members: XmlElement[] = []
    for (const row of rows) {
      const memberName = row.name.trim()
      if (!memberName) continue
      const member = row.entry ? cloneElement(row.entry) : emptyElement('entry')
      member.attributes.name = memberName
      setLeaf(member, 'qos-profile', row.profile.trim())
      if (kind === 'regular') {
        const regularRow = row as QosGroupRow
        const iface = regularRow.sourceInterface.trim()
        const subnet = regularRow.sourceSubnet.trim()
        if (iface || subnet) {
          const existingMatch = childOf(member, 'match')
          const match = existingMatch ? cloneElement(existingMatch) : emptyElement('match')
          const existingLocal = childOf(match, 'local-address')
          const local = existingLocal ? cloneElement(existingLocal) : emptyElement('local-address')
          match.children = match.children.filter((child) => child.tag !== 'local-address')
          if (iface) setLeaf(local, 'interface', iface)
          else removeChild(local, 'interface')
          if (subnet) {
            const existingAddress = childOf(local, 'address')
            const address = existingAddress ? cloneElement(existingAddress) : emptyElement('address')
            const nonMembers = address.children.filter((child) => child.tag !== 'member')
            const addressMember = emptyElement('member')
            addressMember.text = subnet
            address.children = [...nonMembers, addressMember]
            local.children = local.children.filter((child) => child.tag !== 'address')
            local.children.push(address)
          } else {
            removeChild(local, 'address')
          }
          match.children.push(local)
          member.children = member.children.filter((child) => child.tag !== 'match')
          member.children.push(match)
        } else {
          removeChild(member, 'match')
        }
      }
      members.push(member)
    }

    const nextEntries = [...otherGroups]
    if (members.length > 0) {
      const group = targetGroup
        ? cloneElement(targetGroup)
        : emptyElement('entry', { name: groupName })
      group.attributes.name = groupName
      group.children = group.children.filter((child) => child.tag !== 'members')
      const memberContainer = emptyElement('members')
      memberContainer.children = members
      group.children.push(memberContainer)
      nextEntries.push(group)
    }

    if (existingGroups) {
      const groups = cloneElement(existingGroups)
      groups.children = [...nonEntries, ...nextEntries]
      replaceChild(traffic, 'groups', groups.children.length > 0 ? groups : null)
    } else if (nextEntries.length > 0) {
      const groups = emptyElement('groups')
      groups.children = nextEntries
      replaceChild(traffic, 'groups', groups)
    }

    if (traffic.children.length > 0) replaceChild(updated, tag, traffic)
    else removeChild(updated, tag)
  }

  updateTraffic(
    'regular-traffic',
    'qos-profile',
    editor.clearTextProfile,
    editor.guaranteed,
    editor.maximum,
    REGULAR_GROUP_NAME,
    editor.regularGroups,
    'regular'
  )
  updateTraffic(
    'tunnel-traffic',
    'per-tunnel-qos-profile',
    editor.tunnelProfile,
    editor.tunnelGuaranteed,
    editor.tunnelMaximum,
    TUNNEL_GROUP_NAME,
    editor.tunnelGroups,
    'tunnel'
  )
  return updated
}

function validateBandwidth(
  value: string,
  labelEn: string,
  labelZh: string,
  isEnglish: boolean
): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  const number = Number(trimmed)
  if (!Number.isFinite(number) || number < 0 || number > MAX_BANDWIDTH) {
    return isEnglish
      ? `${labelEn} must be between 0 and ${MAX_BANDWIDTH}.`
      : `${labelZh}必须在 0 到 ${MAX_BANDWIDTH} 之间。`
  }
  return ''
}

export function QosPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/qos/interface`
  const steps = useMemo<PathStep[]>(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'qos' },
      { key: 'interface' }
    ],
    []
  )

  const [rows, setRows] = useState<QosRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<QosEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [dialogTab, setDialogTab] = useState<QosTab>('physical')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [interfaces, setInterfaces] = useState<string[]>([])
  const [profiles, setProfiles] = useState<string[]>([])

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  const fetchNode = useCallback(
    async (xpath: string, pathSteps: PathStep[]): Promise<XmlElement | null> => {
      try {
        const response = await window.pa.executeRawApi({ action: 'get', xpath })
        if (!response.ok) return null
        return parseConfigResponse(response.data.raw, pathSteps)
      } catch {
        return null
      }
    },
    []
  )

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const configuration = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
        if (cancelled) return
        const node = parseConfigResponse(configuration.raw, steps)
        setRows(
          (node?.children ?? [])
            .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
            .map(readRow)
            .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
        )
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setRows([])
        else {
          setError(messageOf(loadError))
          setRows([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [baseXPath, reloadKey, steps])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const [ifaceNode, profileNode] = await Promise.all([
        fetchNode(`/config/devices/entry[@name='${DEVICE_NAME}']/network/interface`, [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'network' },
          { key: 'interface' }
        ]),
        fetchNode(`/config/devices/entry[@name='${DEVICE_NAME}']/network/qos/profile`, [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'network' },
          { key: 'qos' },
          { key: 'profile' }
        ])
      ])
      if (cancelled) return
      const ifaceNames: string[] = []
      for (const branchName of ['ethernet', 'aggregate-ethernet', 'vlan', 'loopback', 'tunnel', 'sdwan']) {
        const branch = childOf(ifaceNode, branchName)
        for (const entry of (branch?.children ?? []).filter(
          (child) => child.tag === 'entry' && child.attributes.name
        )) {
          ifaceNames.push(entry.attributes.name ?? '')
        }
      }
      setInterfaces(
        [...new Set(ifaceNames)].sort((left, right) =>
          left.localeCompare(right, undefined, { numeric: true })
        )
      )
      setProfiles(
        (profileNode?.children ?? [])
          .filter((child) => child.tag === 'entry' && child.attributes.name)
          .map((child) => child.attributes.name ?? '')
          .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
      )
    })()
    return () => {
      cancelled = true
    }
  }, [fetchNode, reloadKey])

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter(
      (row) =>
        !needle ||
        [
          row.name,
          row.clearTextProfile,
          row.tunnelProfile,
          row.guaranteed,
          row.maximum,
          row.regularGroups.map((group) => group.name).join(' '),
          row.tunnelGroups.map((group) => group.name).join(' ')
        ]
          .join(' ')
          .toLowerCase()
          .includes(needle)
    )
  }, [query, rows])

  const { page, setPage, pageCount, pageItems, total } = usePagedList(filteredRows, query)

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      entry: null,
      name: '',
      enabled: true,
      egressMax: '0',
      clearTextProfile: '',
      tunnelProfile: '',
      guaranteed: '0',
      maximum: '0',
      regularGroups: [],
      tunnelGuaranteed: '0',
      tunnelMaximum: '0',
      tunnelGroups: []
    })
    setDirty(false)
    setDialogTab('physical')
    setFormError('')
  }

  const openEdit = (row: QosRow): void => {
    setEditor(toEditor(row))
    setDirty(false)
    setDialogTab('physical')
    setFormError('')
  }

  const updateEditor = (patch: Partial<QosEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this QoS interface will be lost on close.'
          : '当前 QoS 接口的修改尚未保存，关闭后会丢失。',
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
    const errors = [
      validateBandwidth(editor.egressMax, 'Egress Max', '最大出口', isEnglish),
      validateBandwidth(editor.guaranteed, 'Egress Guaranteed', '保证出口', isEnglish),
      validateBandwidth(editor.maximum, 'Egress Max', '最大出口', isEnglish),
      validateBandwidth(editor.tunnelGuaranteed, 'Egress Guaranteed', '保证出口', isEnglish),
      validateBandwidth(editor.tunnelMaximum, 'Egress Max', '最大出口', isEnglish)
    ].filter(Boolean)
    if (errors.length > 0) {
      setFormError(errors[0])
      return
    }
    if (!name) {
      setFormError(isEnglish ? 'Select an interface.' : '请选择接口。')
      return
    }
    if (name.length > MAX_NAME) {
      setFormError(
        isEnglish ? 'The interface name can be up to 31 characters.' : '接口名称最多 31 个字符。'
      )
      return
    }
    if (editor.isNew && rows.some((row) => row.name === name)) {
      setFormError(
        isEnglish ? 'A QoS entry for this interface already exists.' : '该接口已存在 QoS 配置。'
      )
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const updated = applyQosEditor(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(updated) }
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${escapePredicate(editor.originalName)}']`,
                element: serializeElement(updated)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `QoS interface “${name}” created (not yet committed).`
            : `已创建 QoS 接口“${name}”（尚未提交）。`
          : isEnglish
            ? `QoS interface “${name}” saved (not yet committed).`
            : `已保存 QoS 接口“${name}”（尚未提交）。`,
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

  const removeRow = async (row: QosRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete QoS Interface' : '删除 QoS 接口',
      message: isEnglish
        ? `Delete QoS entry for “${row.name}”?`
        : `确定删除“${row.name}”的 QoS 配置吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${baseXPath}/entry[@name='${escapePredicate(row.name)}']`
        })
      )
      notify(
        isEnglish
          ? `QoS interface “${row.name}” deleted (not yet committed).`
          : `已删除 QoS 接口“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Guaranteed Egress (Mbps)', 'Maximum Egress (Mbps)', 'Profile', 'Enabled']
    const lines = filteredRows.map((row) =>
      [
        row.name,
        row.guaranteed,
        row.maximum,
        row.clearTextProfile || 'None',
        row.enabled ? 'Yes' : 'No'
      ]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'qos-interfaces.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const updateRegularGroup = (key: string, patch: Partial<QosGroupRow>): void => {
    if (!editor) return
    updateEditor({
      regularGroups: editor.regularGroups.map((group) =>
        group.key === key ? { ...group, ...patch } : group
      )
    })
  }

  const updateTunnelGroup = (key: string, patch: Partial<QosTunnelGroupRow>): void => {
    if (!editor) return
    updateEditor({
      tunnelGroups: editor.tunnelGroups.map((group) =>
        group.key === key ? { ...group, ...patch } : group
      )
    })
  }

  const addRegularGroup = (): void => {
    if (!editor) return
    const key = `regular-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    updateEditor({
      regularGroups: [
        ...editor.regularGroups,
        { key, name: '', profile: '', sourceInterface: '', sourceSubnet: '', entry: null }
      ]
    })
  }

  const addTunnelGroup = (): void => {
    if (!editor) return
    const key = `tunnel-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    updateEditor({
      tunnelGroups: [...editor.tunnelGroups, { key, name: '', profile: '', entry: null }]
    })
  }

  const renderProfileOptions = (current: string): JSX.Element[] => [
    <option key="__none" value="">
      {isEnglish ? 'None' : '无'}
    </option>,
    ...(current && !profiles.includes(current)
      ? [
          <option key={`__current-${current}`} value={current}>
            {current}
          </option>
        ]
      : []),
    ...profiles.map((name) => (
      <option key={name} value={name}>
        {name}
      </option>
    ))
  ]

  const loadingState = loading && rows.length === 0 && !error

  return (
    <div className="page qos-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > QoS' : '网络 > QoS'}
        title="QoS"
        description={
          isEnglish
            ? 'Configure per-interface QoS enforcement, default QoS profiles and regular or tunnel traffic groups.'
            : '按接口配置 QoS 限速、默认 QoS 配置文件以及明文/隧道流量组。'
        }
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
            onClick={reload}
            disabled={loading}
          >
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：QoS 编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load QoS interfaces: ' : 'QoS 接口读取失败：'}
          {error}
          <button type="button" className="text-link qos-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel qos-panel">
        <div className="panel-toolbar qos-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search interface, profile or group...' : '搜索接口、配置文件或流量组...'}
          />
          <div className="toolbar-meta qos-toolbar-meta">
            {query ? (
              <Badge tone="blue">{isEnglish ? `${total} matched` : `筛选出 ${total} 条`}</Badge>
            ) : (
              <span>{isEnglish ? `${total} total` : `共 ${total} 个接口`}</span>
            )}
            <Button
              variant="ghost"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={filteredRows.length === 0}
            >
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={offline || loading}
            >
              {isEnglish ? 'Add QoS Interface' : '新建 QoS 接口'}
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : filteredRows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={26} /> : <Gauge size={26} />}
            title={
              query
                ? isEnglish
                  ? 'No matching QoS interfaces'
                  : '没有匹配的 QoS 接口'
                : isEnglish
                  ? 'No QoS interfaces yet'
                  : '还没有 QoS 接口'
            }
            description={
              query
                ? isEnglish
                  ? 'Try another search keyword.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Add a QoS entry for an interface, then set its egress limits and traffic groups.'
                  : '为接口添加 QoS 配置，并设置出口限速与流量组。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear Search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={15} />}
                  onClick={openCreate}
                  disabled={offline}
                >
                  {isEnglish ? 'Add QoS Interface' : '新建 QoS 接口'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table qos-table">
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Interface Name' : '接口名称'}</th>
                    <th>{isEnglish ? 'Guaranteed Egress (Mbps)' : '保证出口 (Mbps)'}</th>
                    <th>{isEnglish ? 'Maximum Egress (Mbps)' : '最大出口 (Mbps)'}</th>
                    <th>{isEnglish ? 'Profile' : '配置文件'}</th>
                    <th>{isEnglish ? 'Enabled' : '启用'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.name}>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          title={row.name}
                          onClick={() => openEdit(row)}
                          disabled={loading}
                        >
                          {row.name}
                        </button>
                      </td>
                      <td>{row.guaranteed || '0'}</td>
                      <td>{row.maximum || '0'}</td>
                      <td>{row.clearTextProfile || (isEnglish ? 'None' : '无')}</td>
                      <td>
                        <Badge tone={row.enabled ? 'green' : 'neutral'}>
                          {row.enabled ? (isEnglish ? 'Yes' : '是') : isEnglish ? 'No' : '否'}
                        </Badge>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`}
                            onClick={() => openEdit(row)}
                            disabled={loading}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`}
                            tone="danger"
                            onClick={() => void removeRow(row)}
                            disabled={offline || loading}
                          >
                            <Trash2 size={15} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? 'Add QoS Interface'
                : '新建 QoS 接口'
              : isEnglish
                ? `Edit “${editor.name}”`
                : `编辑 QoS 接口“${editor.name}”`
            : ''
        }
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={820}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="qos-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                icon={<Plus size={15} />}
                loading={saving}
                disabled={saving || offline}
                onClick={() => void save()}
              >
                {isEnglish ? 'Save QoS Interface' : '保存 QoS 接口'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="qos-editor">
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="qos-tabs" role="tablist" aria-label={isEnglish ? 'QoS tabs' : 'QoS 页签'}>
              <button
                type="button"
                role="tab"
                aria-selected={dialogTab === 'physical'}
                className={`qos-tab ${dialogTab === 'physical' ? 'is-active' : ''}`}
                onClick={() => setDialogTab('physical')}
              >
                {isEnglish ? 'Physical Interface' : '物理接口'}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={dialogTab === 'clear'}
                className={`qos-tab ${dialogTab === 'clear' ? 'is-active' : ''}`}
                onClick={() => setDialogTab('clear')}
              >
                {isEnglish ? 'Clear Text Traffic' : '明文流量'}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={dialogTab === 'tunnel'}
                className={`qos-tab ${dialogTab === 'tunnel' ? 'is-active' : ''}`}
                onClick={() => setDialogTab('tunnel')}
              >
                {isEnglish ? 'Tunneled Traffic' : '隧道流量'}
              </button>
            </div>

            {dialogTab === 'physical' ? (
              <div className="qos-section">
                <Field
                  label={isEnglish ? 'Interface Name' : '接口名称'}
                  required
                  hint={
                    isEnglish
                      ? 'The interface is the QoS entry key and cannot be changed after creation.'
                      : '接口名称是 QoS 条目的键，创建后不可修改。'
                  }
                >
                  <SelectInput
                    value={editor.name}
                    disabled={!editor.isNew || saving}
                    onChange={(event) => updateEditor({ name: event.target.value })}
                  >
                    <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
                    {editor.name && !interfaces.includes(editor.name) ? (
                      <option value={editor.name}>{editor.name}</option>
                    ) : null}
                    {interfaces.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
                <Field
                  label={isEnglish ? 'Egress Max (Mbps)' : '最大出口 (Mbps)'}
                  hint={isEnglish ? '0–16000 Mbps.' : '0–16000 Mbps。'}
                >
                  <TextInput
                    value={editor.egressMax}
                    inputMode="decimal"
                    placeholder="0"
                    spellCheck={false}
                    onChange={(event) => updateEditor({ egressMax: event.target.value })}
                  />
                </Field>
                <Checkbox
                  checked={editor.enabled}
                  label={
                    isEnglish ? 'Turn on QoS feature on this interface' : '在此接口上启用 QoS 功能'
                  }
                  onChange={(event) => updateEditor({ enabled: event.target.checked })}
                />
                <div className="qos-section-head">
                  <h3>{isEnglish ? 'Default Profile' : '默认配置文件'}</h3>
                </div>
                <div className="qos-form-grid">
                  <Field label={isEnglish ? 'Clear Text' : '明文'}>
                    <SelectInput
                      value={editor.clearTextProfile}
                      onChange={(event) => updateEditor({ clearTextProfile: event.target.value })}
                    >
                      {renderProfileOptions(editor.clearTextProfile)}
                    </SelectInput>
                  </Field>
                  <Field label={isEnglish ? 'Tunnel Interface' : '隧道接口'}>
                    <SelectInput
                      value={editor.tunnelProfile}
                      onChange={(event) => updateEditor({ tunnelProfile: event.target.value })}
                    >
                      {renderProfileOptions(editor.tunnelProfile)}
                    </SelectInput>
                  </Field>
                </div>
              </div>
            ) : null}

            {dialogTab === 'clear' ? (
              <div className="qos-section">
                <div className="qos-form-grid">
                  <Field
                    label={isEnglish ? 'Egress Guaranteed (Mbps)' : '保证出口 (Mbps)'}
                    hint={isEnglish ? '0–16000 Mbps.' : '0–16000 Mbps。'}
                  >
                    <TextInput
                      value={editor.guaranteed}
                      inputMode="decimal"
                      placeholder="0"
                      spellCheck={false}
                      onChange={(event) => updateEditor({ guaranteed: event.target.value })}
                    />
                  </Field>
                  <Field
                    label={isEnglish ? 'Egress Max (Mbps)' : '最大出口 (Mbps)'}
                    hint={isEnglish ? '0–16000 Mbps.' : '0–16000 Mbps。'}
                  >
                    <TextInput
                      value={editor.maximum}
                      inputMode="decimal"
                      placeholder="0"
                      spellCheck={false}
                      onChange={(event) => updateEditor({ maximum: event.target.value })}
                    />
                  </Field>
                </div>
                <div className="qos-group-head">
                  <h3>{isEnglish ? 'Regular Traffic Groups' : '明文流量组'}</h3>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Plus size={14} />}
                    onClick={addRegularGroup}
                  >
                    {isEnglish ? 'Add' : '添加'}
                  </Button>
                </div>
                <div className="table-wrap">
                  <table className="data-table qos-group-table">
                    <thead>
                      <tr>
                        <th>{isEnglish ? 'Name' : '名称'}</th>
                        <th>{isEnglish ? 'QoS Profile' : 'QoS 配置文件'}</th>
                        <th>{isEnglish ? 'Source Interface' : '源接口'}</th>
                        <th>{isEnglish ? 'Source Subnet' : '源子网'}</th>
                        <th className="qos-group-remove-col" />
                      </tr>
                    </thead>
                    <tbody>
                      {editor.regularGroups.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="qos-group-empty">
                            {isEnglish
                              ? 'No traffic groups yet. Add one to match traffic on this interface.'
                              : '暂无流量组；可添加流量组以匹配此接口上的流量。'}
                          </td>
                        </tr>
                      ) : (
                        editor.regularGroups.map((group) => (
                          <tr key={group.key}>
                            <td>
                              <TextInput
                                value={group.name}
                                spellCheck={false}
                                aria-label={isEnglish ? 'Group name' : '组名称'}
                                onChange={(event) =>
                                  updateRegularGroup(group.key, { name: event.target.value })
                                }
                              />
                            </td>
                            <td>
                              <SelectInput
                                value={group.profile}
                                aria-label={isEnglish ? 'QoS profile' : 'QoS 配置文件'}
                                onChange={(event) =>
                                  updateRegularGroup(group.key, { profile: event.target.value })
                                }
                              >
                                {renderProfileOptions(group.profile)}
                              </SelectInput>
                            </td>
                            <td>
                              <DatalistInput
                                options={interfaces}
                                value={group.sourceInterface}
                                spellCheck={false}
                                aria-label={isEnglish ? 'Source interface' : '源接口'}
                                onChange={(event) =>
                                  updateRegularGroup(group.key, {
                                    sourceInterface: event.target.value
                                  })
                                }
                              />
                            </td>
                            <td>
                              <TextInput
                                value={group.sourceSubnet}
                                spellCheck={false}
                                aria-label={isEnglish ? 'Source subnet' : '源子网'}
                                placeholder="192.168.1.0/24"
                                onChange={(event) =>
                                  updateRegularGroup(group.key, { sourceSubnet: event.target.value })
                                }
                              />
                            </td>
                            <td className="qos-group-remove-col">
                              <IconButton
                                label={isEnglish ? 'Remove group' : '移除流量组'}
                                tone="danger"
                                onClick={() =>
                                  updateEditor({
                                    regularGroups: editor.regularGroups.filter(
                                      (item) => item.key !== group.key
                                    )
                                  })
                                }
                              >
                                <Trash2 size={14} />
                              </IconButton>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            {dialogTab === 'tunnel' ? (
              <div className="qos-section">
                <div className="qos-form-grid">
                  <Field
                    label={isEnglish ? 'Egress Guaranteed (Mbps)' : '保证出口 (Mbps)'}
                    hint={isEnglish ? '0–16000 Mbps.' : '0–16000 Mbps。'}
                  >
                    <TextInput
                      value={editor.tunnelGuaranteed}
                      inputMode="decimal"
                      placeholder="0"
                      spellCheck={false}
                      onChange={(event) =>
                        updateEditor({ tunnelGuaranteed: event.target.value })
                      }
                    />
                  </Field>
                  <Field
                    label={isEnglish ? 'Egress Max (Mbps)' : '最大出口 (Mbps)'}
                    hint={isEnglish ? '0–16000 Mbps.' : '0–16000 Mbps。'}
                  >
                    <TextInput
                      value={editor.tunnelMaximum}
                      inputMode="decimal"
                      placeholder="0"
                      spellCheck={false}
                      onChange={(event) => updateEditor({ tunnelMaximum: event.target.value })}
                    />
                  </Field>
                </div>
                <div className="qos-group-head">
                  <h3>{isEnglish ? 'Tunnel Traffic Groups' : '隧道流量组'}</h3>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Plus size={14} />}
                    onClick={addTunnelGroup}
                  >
                    {isEnglish ? 'Add' : '添加'}
                  </Button>
                </div>
                <div className="table-wrap">
                  <table className="data-table qos-group-table qos-tunnel-table">
                    <thead>
                      <tr>
                        <th>{isEnglish ? 'Tunnel Interface' : '隧道接口'}</th>
                        <th>{isEnglish ? 'QoS Profile' : 'QoS 配置文件'}</th>
                        <th className="qos-group-remove-col" />
                      </tr>
                    </thead>
                    <tbody>
                      {editor.tunnelGroups.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="qos-group-empty">
                            {isEnglish
                              ? 'No tunnel traffic groups yet.'
                              : '暂无隧道流量组。'}
                          </td>
                        </tr>
                      ) : (
                        editor.tunnelGroups.map((group) => (
                          <tr key={group.key}>
                            <td>
                              <TextInput
                                value={group.name}
                                spellCheck={false}
                                aria-label={isEnglish ? 'Tunnel interface' : '隧道接口'}
                                onChange={(event) =>
                                  updateTunnelGroup(group.key, { name: event.target.value })
                                }
                              />
                            </td>
                            <td>
                              <SelectInput
                                value={group.profile}
                                aria-label={isEnglish ? 'QoS profile' : 'QoS 配置文件'}
                                onChange={(event) =>
                                  updateTunnelGroup(group.key, { profile: event.target.value })
                                }
                              >
                                {renderProfileOptions(group.profile)}
                              </SelectInput>
                            </td>
                            <td className="qos-group-remove-col">
                              <IconButton
                                label={isEnglish ? 'Remove tunnel group' : '移除隧道流量组'}
                                tone="danger"
                                onClick={() =>
                                  updateEditor({
                                    tunnelGroups: editor.tunnelGroups.filter(
                                      (item) => item.key !== group.key
                                    )
                                  })
                                }
                              >
                                <Trash2 size={14} />
                              </IconButton>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            <div className="qos-editor-note">
              {isEnglish
                ? 'Only the candidate configuration is changed; commit separately to apply. Unknown PAN-OS fields are preserved.'
                : '仅写入候选配置，需另行提交；未识别的 PAN-OS 字段会被保留。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
