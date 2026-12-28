import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, FileDown } from 'lucide-react'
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
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicNetworkGeneric.css'

const DEVICE_NAME = 'localhost.localdomain'
const MAX_NAME = 31
const MAX_BANDWIDTH = 16000

type QosGroupRow = { key: string; name: string; profile: string; sourceInterface: string; sourceSubnet: string }
type QosTunnelGroupRow = { key: string; name: string; profile: string }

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
  if (value) {
    const node = emptyElement(tag)
    node.text = value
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
  const entry = (groups?.children ?? []).find((child) => child.tag === 'entry' && child.attributes.name === groupName)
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
    regularGroups: readGroups(regular, 'regular-traffic-group').map((member, index) => ({
      key: `regular-${index}-${member.attributes.name ?? ''}`,
      name: member.attributes.name ?? '',
      profile: readText(member, 'qos-profile'),
      sourceInterface: readText(childOf(childOf(member, 'match'), 'local-address'), 'interface'),
      sourceSubnet: readAddressMember(childOf(member, 'match'))
    })),
    tunnelGuaranteed: readText(tunnelBandwidth, 'egress-guaranteed', '0'),
    tunnelMaximum: readText(tunnelBandwidth, 'egress-max', '0'),
    tunnelGroups: readGroups(tunnel, 'tunnel-traffic-group').map((member, index) => ({
      key: `tunnel-${index}-${member.attributes.name ?? ''}`,
      name: member.attributes.name ?? '',
      profile: readText(member, 'qos-profile')
    }))
  }
}

function toEditor(row: QosRow): QosEditor {
  return {
    ...row,
    isNew: false,
    originalName: row.name,
    entry: cloneElement(row.entry),
    regularGroups: row.regularGroups.map((group) => ({ ...group })),
    tunnelGroups: row.tunnelGroups.map((group) => ({ ...group }))
  }
}

function groupEntry(name: string, children: XmlElement[]): XmlElement {
  const entry = emptyElement('entry', { name })
  entry.children = children
  return entry
}

function applyQosEditor(editor: QosEditor): XmlElement {
  const updated = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  updated.attributes.name = editor.name.trim()
  setLeaf(updated, 'enabled', editor.enabled ? 'yes' : 'no')

  if (editor.egressMax.trim()) {
    const bandwidth = ensureChild(updated, 'interface-bandwidth')
    setLeaf(bandwidth, 'egress-max', editor.egressMax.trim())
  } else {
    removeChild(updated, 'interface-bandwidth')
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
    if (!existing && !profile.trim() && !guaranteed.trim() && !maximum.trim() && rows.length === 0) return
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
    const groupEntries = (existingGroups?.children ?? []).filter((child) => child.tag === 'entry' && child.attributes.name !== groupName)
    const members: XmlElement[] = []
    for (const row of rows) {
      const name = row.name.trim()
      if (!name) continue
      const member = emptyElement('entry', { name })
      setLeaf(member, 'qos-profile', row.profile.trim())
      if (kind === 'regular') {
        const regularRow = row as QosGroupRow
        if (regularRow.sourceInterface.trim() || regularRow.sourceSubnet.trim()) {
          const match = emptyElement('match')
          const local = emptyElement('local-address')
          if (regularRow.sourceInterface.trim()) {
            const iface = emptyElement('interface')
            iface.text = regularRow.sourceInterface.trim()
            local.children.push(iface)
          }
          if (regularRow.sourceSubnet.trim()) {
            const address = emptyElement('address')
            const addressMember = emptyElement('member')
            addressMember.text = regularRow.sourceSubnet.trim()
            address.children.push(addressMember)
            local.children.push(address)
          }
          match.children.push(local)
          member.children.push(match)
        }
      }
      members.push(member)
    }
    const newGroupEntries = members.length > 0
      ? [emptyElement('entry', { name: groupName }), ...groupEntries]
      : groupEntries
    if (members.length > 0) {
      const group = newGroupEntries[0]
      const memberContainer = emptyElement('members')
      memberContainer.children = members
      group.children = [memberContainer]
    }
    const allNonEntries = (existingGroups?.children ?? []).filter((child) => child.tag !== 'entry')
    if (newGroupEntries.length > 0) {
      const groups = existingGroups ? cloneElement(existingGroups) : emptyElement('groups')
      groups.children = [...allNonEntries, ...newGroupEntries]
      replaceChild(traffic, 'groups', groups)
    } else {
      removeChild(traffic, 'groups')
    }

    if (traffic.children.length > 0) replaceChild(updated, tag, traffic)
    else removeChild(updated, tag)
  }

  updateTraffic('regular-traffic', 'qos-profile', editor.clearTextProfile, editor.guaranteed, editor.maximum, 'regular-traffic-group', editor.regularGroups, 'regular')
  updateTraffic('tunnel-traffic', 'per-tunnel-qos-profile', editor.tunnelProfile, editor.tunnelGuaranteed, editor.tunnelMaximum, 'tunnel-traffic-group', editor.tunnelGroups, 'tunnel')
  return updated
}

function validateBandwidth(value: string, label: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  const number = Number(trimmed)
  if (!Number.isFinite(number) || number < 0 || number > MAX_BANDWIDTH) return `${label} must be between 0 and ${MAX_BANDWIDTH}.`
  return ''
}

export function ClassicQosPage(): JSX.Element {
  const { offline, language, session, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/qos/interface`
  const steps = useMemo<PathStep[]>(() => [
    { key: 'devices' },
    { key: 'entry', name: DEVICE_NAME },
    { key: 'network' },
    { key: 'qos' },
    { key: 'interface' }
  ], [])

  const [rows, setRows] = useState<QosRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<QosEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<QosTab>('physical')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [groupSelection, setGroupSelection] = useState<string[]>([])
  const [tunnelGroupSelection, setTunnelGroupSelection] = useState<string[]>([])
  const [interfaces, setInterfaces] = useState<string[]>([])
  const [profiles, setProfiles] = useState<string[]>([])

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  const fetchNode = useCallback(async (xpath: string, pathSteps: PathStep[]): Promise<XmlElement | null> => {
    try {
      const response = await window.pa.executeRawApi({ action: 'get', xpath })
      if (!response.ok) return null
      return parseConfigResponse(response.data.raw, pathSteps)
    } catch {
      return null
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const configuration = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
        if (cancelled) return
        const node = parseConfigResponse(configuration.raw, steps)
        setRows((node?.children ?? [])
          .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
          .map(readRow)
          .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true })))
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
  }, [baseXPath, steps, reloadKey])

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
        for (const entry of (branch?.children ?? []).filter((child) => child.tag === 'entry' && child.attributes.name)) {
          ifaceNames.push(entry.attributes.name ?? '')
        }
      }
      setInterfaces([...new Set(ifaceNames)].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
      setProfiles(((profileNode?.children ?? []).filter((child) => child.tag === 'entry' && child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
    })()
    return () => {
      cancelled = true
    }
  }, [fetchNode])

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter((row) => !needle || [row.name, row.clearTextProfile, row.tunnelProfile].join(' ').toLowerCase().includes(needle))
  }, [query, rows])

  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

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
    setDialogTab('physical')
    setGroupSelection([])
    setTunnelGroupSelection([])
    setFormError('')
  }

  const openEdit = (row: QosRow): void => {
    setEditor(toEditor(row))
    setDialogTab('physical')
    setGroupSelection([])
    setTunnelGroupSelection([])
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }

  const updateEditor = (patch: Partial<QosEditor>): void => {
    setEditor((current) => current ? { ...current, ...patch } : current)
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    const errors = [
      validateBandwidth(editor.egressMax, isEnglish ? 'Egress Max' : 'Egress Max'),
      validateBandwidth(editor.guaranteed, isEnglish ? 'Egress Guaranteed' : 'Egress Guaranteed'),
      validateBandwidth(editor.maximum, isEnglish ? 'Egress Max' : 'Egress Max'),
      validateBandwidth(editor.tunnelGuaranteed, isEnglish ? 'Egress Guaranteed' : 'Egress Guaranteed'),
      validateBandwidth(editor.tunnelMaximum, isEnglish ? 'Egress Max' : 'Egress Max')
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
      setFormError(isEnglish ? 'The interface name can be up to 31 characters.' : '接口名称最多 31 个字符。')
      return
    }
    if (editor.isNew && rows.some((row) => row.name === name)) {
      setFormError(isEnglish ? 'A QoS entry for this interface already exists.' : '该接口已存在 QoS 配置。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const updated = applyQosEditor(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(updated) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${escapePredicate(editor.originalName)}']`, element: serializeElement(updated) }))
      notify(editor.isNew
        ? isEnglish ? `QoS interface “${name}” created (not yet committed).` : `已创建 QoS 接口“${name}”（尚未提交）。`
        : isEnglish ? `QoS interface “${name}” saved (not yet committed).` : `已保存 QoS 接口“${name}”（尚未提交）。`, 'success')
      setEditor(null)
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
      title: isEnglish ? 'Delete QoS Interface' : '删除 QoS 接口',
      message: selectedRows.length === 1
        ? isEnglish ? `Delete QoS entry for “${selectedRows[0].name}”?` : `确定删除“${selectedRows[0].name}”的 QoS 配置吗？`
        : isEnglish ? `Delete ${selectedRows.length} selected QoS interfaces?` : `确定删除选中的 ${selectedRows.length} 个 QoS 接口配置吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${escapePredicate(row.name)}']` }))
      }
      notify(isEnglish ? `${selectedRows.length} QoS interface(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个 QoS 接口配置（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Guaranteed Egress (Mbps)', 'Maximum Egress (Mbps)', 'Profile', 'Enabled']
    const lines = rows.map((row) => [row.name, row.guaranteed, row.maximum, row.clearTextProfile || 'None', row.enabled ? 'Yes' : 'No'].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'qos-interfaces.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    {
      key: 'name',
      label: isEnglish ? 'NAME' : '名称',
      width: 190,
      render: (row: QosRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button>
    },
    {
      key: 'guaranteed',
      label: isEnglish ? 'GUARANTEED EGRESS (MBPS)' : '保证出口 (Mbps)',
      width: 190,
      render: (row: QosRow) => row.guaranteed || '0'
    },
    {
      key: 'maximum',
      label: isEnglish ? 'MAXIMUM EGRESS (MBPS)' : '最大出口 (Mbps)',
      width: 190,
      render: (row: QosRow) => row.maximum || '0'
    },
    {
      key: 'profile',
      label: isEnglish ? 'PROFILE' : '配置',
      width: 190,
      render: (row: QosRow) => row.clearTextProfile || (isEnglish ? 'None' : '无')
    },
    {
      key: 'enabled',
      label: isEnglish ? 'ENABLED' : '启用',
      width: 90,
      render: (row: QosRow) => row.enabled ? (isEnglish ? 'Yes' : '是') : (isEnglish ? 'No' : '否')
    }
  ]

  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  const updateRegularGroup = (key: string, patch: Partial<QosGroupRow>): void => {
    if (!editor) return
    updateEditor({ regularGroups: editor.regularGroups.map((group) => group.key === key ? { ...group, ...patch } : group) })
  }

  const updateTunnelGroup = (key: string, patch: Partial<QosTunnelGroupRow>): void => {
    if (!editor) return
    updateEditor({ tunnelGroups: editor.tunnelGroups.map((group) => group.key === key ? { ...group, ...patch } : group) })
  }

  const addRegularGroup = (): void => {
    if (!editor) return
    const key = `regular-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    updateEditor({ regularGroups: [...editor.regularGroups, { key, name: '', profile: '', sourceInterface: '', sourceSubnet: '' }] })
  }

  const addTunnelGroup = (): void => {
    if (!editor) return
    const key = `tunnel-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    updateEditor({ tunnelGroups: [...editor.tunnelGroups, { key, name: '', profile: '' }] })
  }

  return (
    <div className="cwui-page cwui-qos-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：QoS 编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load QoS interfaces: ' : 'QoS 接口读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={filteredRows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid
        groups={[{ columns }]}
        rows={filteredRows}
        rowKey={(row) => row.name}
        selectedKeys={selectedKeys}
        onSelectKeys={setSelectedKeys}
        loading={loading}
        isEnglish={isEnglish}
      />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'QoS Interface' : 'QoS 接口'}
          isEnglish={isEnglish}
          onCancel={closeEditor}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
          width={700}
        >
          <div className="cwui-dialog-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={dialogTab === 'physical'} className={`cwui-dialog-tab ${dialogTab === 'physical' ? 'is-active' : ''}`} onClick={() => setDialogTab('physical')}>{isEnglish ? 'Physical Interface' : '物理接口'}</button>
            <button type="button" role="tab" aria-selected={dialogTab === 'clear'} className={`cwui-dialog-tab ${dialogTab === 'clear' ? 'is-active' : ''}`} onClick={() => setDialogTab('clear')}>{isEnglish ? 'Clear Text Traffic' : '明文流量'}</button>
            <button type="button" role="tab" aria-selected={dialogTab === 'tunnel'} className={`cwui-dialog-tab ${dialogTab === 'tunnel' ? 'is-active' : ''}`} onClick={() => setDialogTab('tunnel')}>{isEnglish ? 'Tunneled Traffic' : '隧道流量'}</button>
          </div>
          {dialogTab === 'physical' ? (
            <div className="cwui-form cwui-qos-dialog">
              <CwFormRow label={isEnglish ? 'Interface Name' : '接口名称'}>
                <select id="cw-qos-interface" className={`cwui-select ${!editor.name ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} onChange={(event) => updateEditor({ name: event.target.value })}>
                  <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
                  {editor.name && !interfaces.includes(editor.name) ? <option value={editor.name}>{editor.name}</option> : null}
                  {interfaces.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Egress Max (Mbps)' : '最大出口 (Mbps)'}>
                <input id="cw-qos-egress-max" className="cwui-input" value={editor.egressMax} inputMode="decimal" placeholder="0" spellCheck={false} onChange={(event) => updateEditor({ egressMax: event.target.value })} />
              </CwFormRow>
              <CwFormRow label="">
                <label className="cwui-check"><input id="cw-qos-enabled" type="checkbox" checked={editor.enabled} onChange={(event) => updateEditor({ enabled: event.target.checked })} /><span>{isEnglish ? 'Turn on QoS feature on this interface' : '在此接口上启用 QoS 功能'}</span></label>
              </CwFormRow>
              <fieldset className="cwui-fieldset">
                <legend>{isEnglish ? 'Default Profile' : '默认配置文件'}</legend>
                <CwFormRow label={isEnglish ? 'Clear Text' : '明文'}>
                  <select id="cw-qos-clear-profile" className="cwui-select" value={editor.clearTextProfile} onChange={(event) => updateEditor({ clearTextProfile: event.target.value })}>
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    {editor.clearTextProfile && !profiles.includes(editor.clearTextProfile) ? <option value={editor.clearTextProfile}>{editor.clearTextProfile}</option> : null}
                    {profiles.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Tunnel Interface' : '隧道接口'}>
                  <select id="cw-qos-tunnel-profile" className="cwui-select" value={editor.tunnelProfile} onChange={(event) => updateEditor({ tunnelProfile: event.target.value })}>
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    {editor.tunnelProfile && !profiles.includes(editor.tunnelProfile) ? <option value={editor.tunnelProfile}>{editor.tunnelProfile}</option> : null}
                    {profiles.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </CwFormRow>
              </fieldset>
            </div>
          ) : null}
          {dialogTab === 'clear' ? (
            <div className="cwui-form cwui-qos-dialog">
              <CwFormRow label={isEnglish ? 'Egress Guaranteed (Mbps)' : '保证出口 (Mbps)'}>
                <input id="cw-qos-guaranteed" className="cwui-input" value={editor.guaranteed} inputMode="decimal" placeholder="0" spellCheck={false} onChange={(event) => updateEditor({ guaranteed: event.target.value })} />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Egress Max (Mbps)' : '最大出口 (Mbps)'}>
                <input id="cw-qos-maximum" className="cwui-input" value={editor.maximum} inputMode="decimal" placeholder="0" spellCheck={false} onChange={(event) => updateEditor({ maximum: event.target.value })} />
              </CwFormRow>
              <div className="cwui-qos-group-wrap">
                <table className="cwui-auth-grid cwui-qos-group-table">
                  <thead>
                    <tr>
                      <th><input type="checkbox" checked={editor.regularGroups.length > 0 && groupSelection.length === editor.regularGroups.length} aria-label={isEnglish ? 'Select all groups' : '选择全部组'} onChange={(event) => setGroupSelection(event.target.checked ? editor.regularGroups.map((group) => group.key) : [])} /></th>
                      <th>{isEnglish ? 'NAME' : '名称'}</th>
                      <th>{isEnglish ? 'QOS PROFILE' : 'QoS 配置'}</th>
                      <th>{isEnglish ? 'SOURCE INTERFACE' : '源接口'}</th>
                      <th>{isEnglish ? 'SOURCE SUBNET' : '源子网'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {editor.regularGroups.length === 0 ? <tr><td colSpan={5} className="cwui-auth-empty" /></tr> : editor.regularGroups.map((group) => (
                      <tr key={group.key}>
                        <td><input type="checkbox" checked={groupSelection.includes(group.key)} aria-label={isEnglish ? `Select group ${group.name}` : `选择组 ${group.name}`} onChange={(event) => setGroupSelection((current) => event.target.checked ? [...new Set([...current, group.key])] : current.filter((key) => key !== group.key))} /></td>
                        <td><input className="cwui-input" value={group.name} spellCheck={false} aria-label={isEnglish ? 'Group name' : '组名称'} onChange={(event) => updateRegularGroup(group.key, { name: event.target.value })} /></td>
                        <td><select className="cwui-select" value={group.profile} aria-label={isEnglish ? 'QoS profile' : 'QoS 配置'} onChange={(event) => updateRegularGroup(group.key, { profile: event.target.value })}><option value="">{isEnglish ? 'None' : '无'}</option>{group.profile && !profiles.includes(group.profile) ? <option value={group.profile}>{group.profile}</option> : null}{profiles.map((name) => <option key={name} value={name}>{name}</option>)}</select></td>
                        <td><input className="cwui-input" list="cw-qos-interfaces" value={group.sourceInterface} spellCheck={false} aria-label={isEnglish ? 'Source interface' : '源接口'} onChange={(event) => updateRegularGroup(group.key, { sourceInterface: event.target.value })} /></td>
                        <td><input className="cwui-input" value={group.sourceSubnet} spellCheck={false} aria-label={isEnglish ? 'Source subnet' : '源子网'} onChange={(event) => updateRegularGroup(group.key, { sourceSubnet: event.target.value })} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="cwui-qos-group-toolbar">
                  <button type="button" className="cwui-btn" onClick={addRegularGroup}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
                  <button type="button" className="cwui-btn" disabled={groupSelection.length === 0} onClick={() => { updateEditor({ regularGroups: editor.regularGroups.filter((group) => !groupSelection.includes(group.key)) }); setGroupSelection([]) }}><CircleMinus size={12} />{isEnglish ? 'Delete' : '删除'}</button>
                </div>
              </div>
            </div>
          ) : null}
          {dialogTab === 'tunnel' ? (
            <div className="cwui-form cwui-qos-dialog">
              <CwFormRow label={isEnglish ? 'Egress Guaranteed (Mbps)' : '保证出口 (Mbps)'}>
                <input id="cw-qos-tunnel-guaranteed" className="cwui-input" value={editor.tunnelGuaranteed} inputMode="decimal" placeholder="0" spellCheck={false} onChange={(event) => updateEditor({ tunnelGuaranteed: event.target.value })} />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Egress Max (Mbps)' : '最大出口 (Mbps)'}>
                <input id="cw-qos-tunnel-maximum" className="cwui-input" value={editor.tunnelMaximum} inputMode="decimal" placeholder="0" spellCheck={false} onChange={(event) => updateEditor({ tunnelMaximum: event.target.value })} />
              </CwFormRow>
              <div className="cwui-qos-group-wrap">
                <table className="cwui-auth-grid cwui-qos-group-table cwui-qos-tunnel-table">
                  <thead>
                    <tr>
                      <th><input type="checkbox" checked={editor.tunnelGroups.length > 0 && tunnelGroupSelection.length === editor.tunnelGroups.length} aria-label={isEnglish ? 'Select all tunnel groups' : '选择全部隧道组'} onChange={(event) => setTunnelGroupSelection(event.target.checked ? editor.tunnelGroups.map((group) => group.key) : [])} /></th>
                      <th>{isEnglish ? 'TUNNEL INTERFACE' : '隧道接口'}</th>
                      <th>{isEnglish ? 'QOS PROFILE' : 'QoS 配置'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {editor.tunnelGroups.length === 0 ? <tr><td colSpan={3} className="cwui-auth-empty" /></tr> : editor.tunnelGroups.map((group) => (
                      <tr key={group.key}>
                        <td><input type="checkbox" checked={tunnelGroupSelection.includes(group.key)} aria-label={isEnglish ? `Select tunnel ${group.name}` : `选择隧道 ${group.name}`} onChange={(event) => setTunnelGroupSelection((current) => event.target.checked ? [...new Set([...current, group.key])] : current.filter((key) => key !== group.key))} /></td>
                        <td><input className="cwui-input" value={group.name} spellCheck={false} aria-label={isEnglish ? 'Tunnel interface' : '隧道接口'} onChange={(event) => updateTunnelGroup(group.key, { name: event.target.value })} /></td>
                        <td><select className="cwui-select" value={group.profile} aria-label={isEnglish ? 'QoS profile' : 'QoS 配置'} onChange={(event) => updateTunnelGroup(group.key, { profile: event.target.value })}><option value="">{isEnglish ? 'None' : '无'}</option>{group.profile && !profiles.includes(group.profile) ? <option value={group.profile}>{group.profile}</option> : null}{profiles.map((name) => <option key={name} value={name}>{name}</option>)}</select></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="cwui-qos-group-toolbar">
                  <button type="button" className="cwui-btn" onClick={addTunnelGroup}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
                  <button type="button" className="cwui-btn" disabled={tunnelGroupSelection.length === 0} onClick={() => { updateEditor({ tunnelGroups: editor.tunnelGroups.filter((group) => !tunnelGroupSelection.includes(group.key)) }); setTunnelGroupSelection([]) }}><CircleMinus size={12} />{isEnglish ? 'Delete' : '删除'}</button>
                </div>
              </div>
            </div>
          ) : null}
          <datalist id="cw-qos-interfaces">{interfaces.map((name) => <option key={name} value={name} />)}</datalist>
          {formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
    </div>
  )
}
