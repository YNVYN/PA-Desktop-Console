import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, FileDown, RefreshCw } from 'lucide-react'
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
import './ClassicDeviceMisc.css'

const DEVICE_NAME = 'localhost.localdomain'
const PAGE_ID = 'device/vm-info-source'
type VmType = 'AWS-VPC' | 'Google-Compute-Engine' | 'VMware-ESXi' | 'VMware-vCenter'
type GceAuthType = 'service-in-gce' | 'service-account'
const VM_TYPES: Array<{ key: VmType; en: string; zh: string }> = [
  { key: 'AWS-VPC', en: 'AWS VPC', zh: 'AWS VPC' },
  { key: 'Google-Compute-Engine', en: 'Google Compute Engine', zh: 'Google Compute Engine' },
  { key: 'VMware-ESXi', en: 'VMware ESXi', zh: 'VMware ESXi' },
  { key: 'VMware-vCenter', en: 'VMware vCenter', zh: 'VMware vCenter' }
]
interface VmEditor {
  isNew: boolean
  originalName: string
  name: string
  type: VmType
  description: string
  enabled: boolean
  source: string
  accessKeyId: string
  secretAccessKey: string
  confirmSecretAccessKey: string
  updateInterval: string
  timeoutEnable: boolean
  timeout: string
  vpcId: string
  gceAuthType: GceAuthType
  serviceAccountCred: string
  projectId: string
  zoneName: string
  port: string
  username: string
  password: string
}
interface VmRow {
  key: string
  name: string
  entry: XmlElement
  type: VmType
  enabled: boolean
  source: string
  status: string
}
function sourceSteps(vsys: string): PathStep[] {
  return [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsys }, { key: 'vm-info-source' }]
}
function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}
function setText(parent: XmlElement, tag: string, value: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  const trimmed = value.trim()
  if (!trimmed) return
  const child = emptyElement(tag)
  child.text = trimmed
  parent.children.push(child)
}
function setYesNo(parent: XmlElement, tag: string, value: boolean): void {
  const child = childOf(parent, tag) ?? emptyElement(tag)
  child.children = []
  child.text = value ? 'yes' : 'no'
  parent.children = parent.children.filter((item) => item.tag !== tag)
  parent.children.push(child)
}
function typeEntry(entry: XmlElement): { type: VmType; node: XmlElement | null } {
  for (const item of VM_TYPES) {
    const node = childOf(entry, item.key)
    if (node) return { type: item.key, node }
  }
  return { type: 'AWS-VPC', node: null }
}
function typeLabel(type: VmType, isEnglish: boolean): string {
  return VM_TYPES.find((item) => item.key === type)?.[isEnglish ? 'en' : 'zh'] ?? type
}
function baseXPath(vsys: string): string {
  return `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys.replace(/'/g, '&apos;')}']/vm-info-source`
}
function entryXPath(vsys: string, name: string): string {
  return `${baseXPath(vsys)}/entry[@name='${name.replace(/'/g, '&apos;')}']`
}
function readEditor(row: VmRow): VmEditor {
  const { type, node } = typeEntry(row.entry)
  const gceAuth = childOf(node, 'service-auth-type')
  const authType: GceAuthType = childOf(gceAuth, 'service-account') ? 'service-account' : 'service-in-gce'
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    type,
    description: textOf(node, 'description'),
    enabled: row.enabled,
    source: textOf(node, 'source'),
    accessKeyId: textOf(node, 'access-key-id'),
    secretAccessKey: '',
    confirmSecretAccessKey: '',
    updateInterval: textOf(node, 'update-interval') || (type === 'AWS-VPC' || type === 'Google-Compute-Engine' ? '60' : '5'),
    timeoutEnable: textOf(node, 'vm-info-timeout-enable') === 'yes',
    timeout: textOf(node, 'vm-info-timeout') || '2',
    vpcId: textOf(node, 'vpc-id'),
    gceAuthType: authType,
    serviceAccountCred: '',
    projectId: textOf(node, 'project-id'),
    zoneName: textOf(node, 'zone-name'),
    port: textOf(node, 'port') || '443',
    username: textOf(node, 'username'),
    password: ''
  }
}
function blankEditor(type: VmType = 'AWS-VPC'): VmEditor {
  return {
    isNew: true,
    originalName: '',
    name: '',
    type,
    description: '',
    enabled: true,
    source: '',
    accessKeyId: '',
    secretAccessKey: '',
    confirmSecretAccessKey: '',
    updateInterval: type === 'AWS-VPC' || type === 'Google-Compute-Engine' ? '60' : '5',
    timeoutEnable: false,
    timeout: '2',
    vpcId: '',
    gceAuthType: 'service-in-gce',
    serviceAccountCred: '',
    projectId: '',
    zoneName: '',
    port: '443',
    username: '',
    password: ''
  }
}
function buildEntry(editor: VmEditor, original: XmlElement | null, vsys: string): XmlElement {
  const name = editor.isNew ? editor.name.trim() : editor.originalName.trim()
  const entry = original ? cloneElement(original) : emptyElement('entry', { name })
  entry.attributes = { ...entry.attributes, name }
  const current = typeEntry(entry)
  // Keep an existing type branch so unknown fields inside it survive when the type is unchanged.
  let branch: XmlElement
  if (current.type === editor.type && current.node) {
    branch = cloneElement(current.node)
    entry.children = entry.children.filter((child) => child.tag !== current.type)
  } else {
    branch = emptyElement(editor.type)
    entry.children = entry.children.filter((child) => !VM_TYPES.some((item) => item.key === child.tag))
  }
  entry.children.push(branch)
  setText(branch, 'description', editor.description)
  setYesNo(branch, 'disabled', !editor.enabled)
  setYesNo(branch, 'vm-info-timeout-enable', editor.timeoutEnable)
  setText(branch, 'vm-info-timeout', editor.timeout)
  setText(branch, 'update-interval', editor.updateInterval)
  if (editor.type === 'AWS-VPC') {
    setText(branch, 'source', editor.source)
    setText(branch, 'access-key-id', editor.accessKeyId)
    if (editor.secretAccessKey) setText(branch, 'secret-access-key', editor.secretAccessKey)
    setText(branch, 'vpc-id', editor.vpcId)
  } else if (editor.type === 'Google-Compute-Engine') {
    const auth = cloneElement(childOf(branch, 'service-auth-type') ?? emptyElement('service-auth-type'))
    auth.children = []
    if (editor.gceAuthType === 'service-account') {
      const account = emptyElement('service-account')
      if (editor.serviceAccountCred) setText(account, 'service-account-cred', editor.serviceAccountCred)
      else {
        const existing = childOf(childOf(childOf(branch, 'service-auth-type'), 'service-account'), 'service-account-cred')
        if (existing) account.children.push(cloneElement(existing))
      }
      auth.children.push(account)
    } else {
      auth.children.push(emptyElement('service-in-gce'))
    }
    branch.children = branch.children.filter((child) => child.tag !== 'service-auth-type')
    branch.children.push(auth)
    setText(branch, 'project-id', editor.projectId)
    setText(branch, 'zone-name', editor.zoneName)
  } else {
    setText(branch, 'source', editor.source)
    setText(branch, 'port', editor.port)
    setText(branch, 'username', editor.username)
    if (editor.password) setText(branch, 'password', editor.password)
  }
  // Avoid writing an invalid empty base path; caller supplies XPath.
  void vsys
  return entry
}

export function ClassicVmInfoSourcePage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<VmEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [originalEditorEntry, setOriginalEditorEntry] = useState<XmlElement | null>(null)
  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath(vsys) })).catch((failure) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        })
        if (cancelled) return
        const node = parseConfigResponse(result.raw, sourceSteps(vsys))
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
      } catch (loadError) {
        if (cancelled) return
        if (!isMissingNodeError(loadError)) { setError(messageOf(loadError)); setEntries([]) }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [reloadKey, vsys])

  const rows = useMemo<VmRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return [...entries]
      .map((entry) => {
        const name = entry.attributes.name ?? ''
        const { type, node } = typeEntry(entry)
        const source = textOf(node, 'source') || textOf(node, 'project-id') || '—'
        const enabled = textOf(node, 'disabled') !== 'yes'
        return { key: name, name, entry, type, enabled, source, status: '—' }
      })
      .filter((row) => !needle || [row.name, row.source, typeLabel(row.type, isEnglish), row.enabled ? 'enabled' : 'disabled'].join(' ').toLowerCase().includes(needle))
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
  }, [entries, query, isEnglish])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])

  const openCreate = (): void => {
    setEditor(blankEditor())
    setOriginalEditorEntry(null)
    setFormError('')
  }
  const openEdit = (row: VmRow): void => {
    setEditor(readEditor(row))
    setOriginalEditorEntry(row.entry)
    setFormError('')
  }
  const updateEditor = (patch: Partial<VmEditor>): void => setEditor((current) => current ? { ...current, ...patch } : current)
  const validate = (): string => {
    if (!editor) return ''
    if (!editor.name.trim() && editor.isNew) return isEnglish ? 'Name is required.' : '名称为必填项。'
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '') === editor.name.trim())) return isEnglish ? 'A source with this name already exists.' : '已存在同名信息源。'
    if (editor.name.trim().length > 63) return isEnglish ? 'Name must be at most 63 characters.' : '名称最多 63 个字符。'
    if (editor.type === 'AWS-VPC') {
      if (!editor.source.trim()) return isEnglish ? 'Source is required.' : 'Source 为必填项。'
      if (!editor.accessKeyId.trim()) return isEnglish ? 'Access Key ID is required.' : 'Access Key ID 为必填项。'
      if (editor.isNew && !editor.secretAccessKey) return isEnglish ? 'Secret Access Key is required.' : 'Secret Access Key 为必填项。'
      if (editor.secretAccessKey !== editor.confirmSecretAccessKey) return isEnglish ? 'Secret Access Key confirmation does not match.' : '两次输入的 Secret Access Key 不一致。'
      if (!editor.vpcId.trim()) return isEnglish ? 'VPC ID is required.' : 'VPC ID 为必填项。'
    } else if (editor.type === 'Google-Compute-Engine') {
      if (!editor.projectId.trim()) return isEnglish ? 'Project ID is required.' : 'Project ID 为必填项。'
      if (!editor.zoneName.trim()) return isEnglish ? 'Zone Name is required.' : 'Zone Name 为必填项。'
      if (editor.gceAuthType === 'service-account' && editor.isNew && !editor.serviceAccountCred) return isEnglish ? 'Service Account JSON credential is required.' : 'Service Account JSON 凭据为必填项。'
    } else if (!editor.source.trim()) {
      return isEnglish ? 'Source is required.' : 'Source 为必填项。'
    }
    return ''
  }
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const validation = validate()
    if (validation) { setFormError(validation); return }
    setSaving(true)
    setFormError('')
    try {
      const entry = buildEntry(editor, editor.isNew ? null : originalEditorEntry, vsys)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath(vsys), element: serializeElement(entry) }
        : { action: 'edit', xpath: entryXPath(vsys, editor.originalName), element: serializeElement(entry) }))
      setEditor(null)
      setOriginalEditorEntry(null)
      notify(isEnglish ? 'VM Information Source saved to candidate configuration.' : 'VM 信息源已保存到候选配置（尚未提交）。', 'success')
      reload()
    } catch (saveError) {
      setFormError(messageOf(saveError))
    } finally {
      setSaving(false)
    }
  }
  const removeSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({ title: isEnglish ? 'Delete VM Information Source' : '删除 VM 信息源', message: isEnglish ? `Delete ${selectedRows.length} selected source(s)?` : `确定删除选中的 ${selectedRows.length} 个信息源吗？`, confirmLabel: isEnglish ? 'Delete' : '删除', danger: true })
    if (!ok) return
    try {
      for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(vsys, row.name) }))
      setSelectedKeys([])
      reload()
      notify(isEnglish ? 'Deleted from candidate configuration.' : '已从候选配置删除。', 'success')
    } catch (deleteError) { notify(messageOf(deleteError), 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Enabled', 'Source', 'Type', 'Status']
    const lines = rows.map((row) => [row.name, row.enabled ? 'yes' : 'no', row.source, typeLabel(row.type, isEnglish), row.status].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'vm-information-sources.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 220, render: (row: VmRow) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'enabled', label: isEnglish ? 'ENABLED' : '已启用', width: 90, render: (row: VmRow) => <input type="checkbox" checked={row.enabled} readOnly disabled aria-label="enabled" /> },
    { key: 'source', label: isEnglish ? 'SOURCE' : '来源', width: 280, render: (row: VmRow) => row.source },
    { key: 'type', label: isEnglish ? 'TYPE' : '类型', width: 180, render: (row: VmRow) => typeLabel(row.type, isEnglish) },
    { key: 'status', label: isEnglish ? 'STATUS' : '状态', width: 150, render: (row: VmRow) => row.status }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void removeSelected(), disabled: offline || selectedRows.length === 0 },
    { key: 'refresh', label: isEnglish ? 'Refresh Connected' : '刷新已连接', icon: <RefreshCw size={14} />, onClick: reload, disabled: loading },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]
  const isAws = editor?.type === 'AWS-VPC'
  const isGce = editor?.type === 'Google-Compute-Engine'
  const isVmware = editor?.type === 'VMware-ESXi' || editor?.type === 'VMware-vCenter'
  return (
    <div className="cwui-page cwui-device-misc-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load VM information sources: ' : 'VM 信息源读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'VM Information Source Configuration' : 'VM 信息源配置'}
          isEnglish={isEnglish}
          width={680}
          onCancel={() => { setEditor(null); setOriginalEditorEntry(null); setFormError('') }}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-vm-name" className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Type' : '类型'}>
              <select id="cw-vm-type" className="cwui-select" value={editor.type} onChange={(event) => { const type = event.target.value as VmType; updateEditor({ type, updateInterval: type === 'AWS-VPC' || type === 'Google-Compute-Engine' ? '60' : '5' }) }}>
                {VM_TYPES.map((item) => <option key={item.key} value={item.key}>{isEnglish ? item.en : item.zh}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Description' : '描述'}>
              <input id="cw-vm-description" className="cwui-input" value={editor.description} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} />
            </CwFormRow>
            <CwFormRow label=" ">
              <label className="cwui-check"><input id="cw-vm-enabled" type="checkbox" checked={editor.enabled} onChange={(event) => updateEditor({ enabled: event.target.checked })} /><span>{isEnglish ? 'Enabled' : '启用'}</span></label>
            </CwFormRow>
            {isAws ? (
              <>
                <CwFormRow label={isEnglish ? 'Source' : 'Source'}><input id="cw-vm-source" className="cwui-input" value={editor.source} placeholder="ec2.amazonaws.com" spellCheck={false} onChange={(event) => updateEditor({ source: event.target.value })} /></CwFormRow>
                <CwFormRow label={isEnglish ? 'Access Key ID' : 'Access Key ID'}><input id="cw-vm-access-key" className="cwui-input" value={editor.accessKeyId} maxLength={255} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ accessKeyId: event.target.value })} /></CwFormRow>
                <CwFormRow label={isEnglish ? 'Secret Access Key' : 'Secret Access Key'}><input id="cw-vm-secret-key" type="password" className="cwui-input" value={editor.secretAccessKey} maxLength={255} autoComplete="new-password" placeholder={editor.isNew ? undefined : (isEnglish ? 'Leave blank to keep current key' : '留空保持当前密钥')} onChange={(event) => updateEditor({ secretAccessKey: event.target.value })} /></CwFormRow>
                <CwFormRow label={isEnglish ? 'Confirm Secret Access Key' : '确认 Secret Access Key'}><input id="cw-vm-secret-key-confirm" type="password" className="cwui-input" value={editor.confirmSecretAccessKey} maxLength={255} autoComplete="new-password" onChange={(event) => updateEditor({ confirmSecretAccessKey: event.target.value })} /></CwFormRow>
                <CwFormRow label={isEnglish ? 'Update Interval (sec)' : '更新间隔（秒）'}><input id="cw-vm-interval" className="cwui-input" value={editor.updateInterval} inputMode="numeric" onChange={(event) => updateEditor({ updateInterval: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow>
                <CwFormRow label=" "><label className="cwui-check"><input id="cw-vm-timeout-enable" type="checkbox" checked={editor.timeoutEnable} onChange={(event) => updateEditor({ timeoutEnable: event.target.checked })} /><span>{isEnglish ? 'Enable timeout when source is disconnected' : '源断开时启用超时'}</span></label></CwFormRow>
                <CwFormRow label={isEnglish ? 'Timeout (hours)' : '超时（小时）'}><input id="cw-vm-timeout" className="cwui-input" value={editor.timeout} inputMode="numeric" disabled={!editor.timeoutEnable} onChange={(event) => updateEditor({ timeout: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow>
                <CwFormRow label="VPC ID"><input id="cw-vm-vpc" className="cwui-input" value={editor.vpcId} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ vpcId: event.target.value })} /></CwFormRow>
              </>
            ) : null}
            {isGce ? (
              <>
                <CwFormRow label={isEnglish ? 'Service Auth Type' : '服务认证类型'}>
                  <select id="cw-vm-gce-auth" className="cwui-select" value={editor.gceAuthType} onChange={(event) => updateEditor({ gceAuthType: event.target.value as GceAuthType })}>
                    <option value="service-in-gce">{isEnglish ? 'Service running in GCE' : '服务运行在 GCE 中'}</option>
                    <option value="service-account">{isEnglish ? 'Service Account JSON file' : '服务账户 JSON 文件'}</option>
                  </select>
                </CwFormRow>
                {editor.gceAuthType === 'service-account' ? <CwFormRow label={isEnglish ? 'Service Account JSON' : '服务账户 JSON'}><textarea id="cw-vm-gce-cred" className="cwui-input cwui-textarea" value={editor.serviceAccountCred} spellCheck={false} placeholder={isEnglish ? 'Paste service account JSON (leave blank to keep existing)' : '粘贴服务账户 JSON（留空保持现有值）'} onChange={(event) => updateEditor({ serviceAccountCred: event.target.value })} /></CwFormRow> : null}
                <CwFormRow label={isEnglish ? 'Project ID' : 'Project ID'}><input id="cw-vm-project" className="cwui-input" value={editor.projectId} spellCheck={false} onChange={(event) => updateEditor({ projectId: event.target.value })} /></CwFormRow>
                <CwFormRow label={isEnglish ? 'Zone Name' : 'Zone 名称'}><input id="cw-vm-zone" className="cwui-input" value={editor.zoneName} spellCheck={false} onChange={(event) => updateEditor({ zoneName: event.target.value })} /></CwFormRow>
                <CwFormRow label={isEnglish ? 'Update Interval (sec)' : '更新间隔（秒）'}><input id="cw-vm-gce-interval" className="cwui-input" value={editor.updateInterval} inputMode="numeric" onChange={(event) => updateEditor({ updateInterval: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow>
                <CwFormRow label=" "><label className="cwui-check"><input id="cw-vm-gce-timeout-enable" type="checkbox" checked={editor.timeoutEnable} onChange={(event) => updateEditor({ timeoutEnable: event.target.checked })} /><span>{isEnglish ? 'Enable timeout when source is disconnected' : '源断开时启用超时'}</span></label></CwFormRow>
                <CwFormRow label={isEnglish ? 'Timeout (hours)' : '超时（小时）'}><input id="cw-vm-gce-timeout" className="cwui-input" value={editor.timeout} inputMode="numeric" disabled={!editor.timeoutEnable} onChange={(event) => updateEditor({ timeout: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow>
              </>
            ) : null}
            {isVmware ? (
              <>
                <CwFormRow label="Source"><input id="cw-vm-esx-source" className="cwui-input" value={editor.source} spellCheck={false} onChange={(event) => updateEditor({ source: event.target.value })} /></CwFormRow>
                <CwFormRow label="Port"><input id="cw-vm-esx-port" className="cwui-input" value={editor.port} inputMode="numeric" onChange={(event) => updateEditor({ port: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow>
                <CwFormRow label={isEnglish ? 'Username' : '用户名'}><input id="cw-vm-esx-user" className="cwui-input" value={editor.username} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ username: event.target.value })} /></CwFormRow>
                <CwFormRow label={isEnglish ? 'Password' : '密码'}><input id="cw-vm-esx-password" type="password" className="cwui-input" value={editor.password} autoComplete="new-password" placeholder={editor.isNew ? undefined : (isEnglish ? 'Leave blank to keep current password' : '留空保持当前密码')} onChange={(event) => updateEditor({ password: event.target.value })} /></CwFormRow>
                <CwFormRow label={isEnglish ? 'Update Interval (sec)' : '更新间隔（秒）'}><input id="cw-vm-esx-interval" className="cwui-input" value={editor.updateInterval} inputMode="numeric" onChange={(event) => updateEditor({ updateInterval: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow>
                <CwFormRow label=" "><label className="cwui-check"><input id="cw-vm-esx-timeout-enable" type="checkbox" checked={editor.timeoutEnable} onChange={(event) => updateEditor({ timeoutEnable: event.target.checked })} /><span>{isEnglish ? 'Enable timeout when source is disconnected' : '源断开时启用超时'}</span></label></CwFormRow>
                <CwFormRow label={isEnglish ? 'Timeout (hours)' : '超时（小时）'}><input id="cw-vm-esx-timeout" className="cwui-input" value={editor.timeout} inputMode="numeric" disabled={!editor.timeoutEnable} onChange={(event) => updateEditor({ timeout: event.target.value.replace(/[^\d]/g, '') })} /></CwFormRow>
              </>
            ) : null}
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
