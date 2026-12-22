import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CircleMinus,
  CirclePlus,
  Copy,
  FileDown,
  Ticket,
  X
} from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import {
  applyEditor,
  clientConfigCount,
  defaultEditor,
  readEditor,
  validLocalIp,
  validName,
  type PortalEditor
} from './GlobalProtectPortalsPage'
import {
  GP_OS_OPTIONS,
  collectGpInterfaceNames,
  gpEntryNames,
  type GpClientAuthRow
} from './gpShared'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
type PortalTab = 'general' | 'authentication' | 'data' | 'agent' | 'clientless' | 'satellite'
const IP_FAMILIES = [
  { value: 'ipv4', en: 'IPv4 Only', zh: '仅 IPv4' },
  { value: 'ipv6', en: 'IPv6 Only', zh: '仅 IPv6' },
  { value: 'ipv4_ipv6', en: 'IPv4 and IPv6', zh: 'IPv4 与 IPv6' }
]
const TABS: Array<{ key: PortalTab; en: string; zh: string }> = [
  { key: 'general', en: 'General', zh: '常规' },
  { key: 'authentication', en: 'Authentication', zh: '认证' },
  { key: 'data', en: 'Portal Data Collection', zh: '门户数据收集' },
  { key: 'agent', en: 'Agent', zh: 'Agent' },
  { key: 'clientless', en: 'Clientless VPN', zh: '无客户端 VPN' },
  { key: 'satellite', en: 'Satellite', zh: '卫星' }
]

function emptyAuthRow(authProfiles: string[]): GpClientAuthRow {
  return {
    originalName: '',
    name: '',
    os: 'Any',
    authProfile: authProfiles[0] ?? '',
    autoRetrievePasscode: false,
    useDefaultBrowser: false,
    credentialOrCert: 'no',
    usernameLabel: '',
    passwordLabel: '',
    authMessage: '',
    entry: null
  }
}

function pageOptions(current: string): Array<{ value: string; label: string }> {
  const values = new Set<string>([''])
  if (current && current !== 'factory-default') values.add(current)
  return [...values].map((value) => ({ value, label: value || 'factory-default' }))
}

export function ClassicGlobalProtectPortalsPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'global-protect' },
      { key: 'global-protect-portal' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/global-protect/global-protect-portal`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<string[]>([])
  const [sslProfiles, setSslProfiles] = useState<string[]>([])
  const [authProfiles, setAuthProfiles] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<PortalEditor | null>(null)
  const [activeTab, setActiveTab] = useState<PortalTab>('general')
  const [authSelection, setAuthSelection] = useState<number[]>([])
  const [authEditor, setAuthEditor] = useState<{ index: number | null; row: GpClientAuthRow } | null>(null)
  const [authError, setAuthError] = useState('')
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
        const [result, ifaceResult, sslResult, authResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/interface` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/ssl-tls-service-profile' })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/authentication-profile' })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const ifaceSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }]
        setInterfaces(collectGpInterfaceNames(parseConfigResponse(ifaceResult.raw, ifaceSteps)))
        setSslProfiles(gpEntryNames(parseConfigResponse(sslResult.raw, [{ key: 'shared' }, { key: 'ssl-tls-service-profile' }])))
        setAuthProfiles(gpEntryNames(parseConfigResponse(authResult.raw, [{ key: 'shared' }, { key: 'authentication-profile' }])))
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
      return { entry, name, data: readEditor(entry), clientConfigs: clientConfigCount(entry) }
    }).filter(({ name, data }) => {
      if (!needle) return true
      return [name, data.localInterface, data.localIp, data.sslProfile, data.certProfile, ...data.clientAuthRows.map((row) => `${row.name} ${row.authProfile}`)].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const selectedEntries = useMemo(() => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')), [entries, selectedKeys])
  const hasSelection = selectedEntries.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultEditor(), entry: null })
    setActiveTab('general')
    setAuthSelection([])
    setAuthEditor(null)
    setFormError('')
    setDirty(false)
  }
  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, ...readEditor(entry), entry: cloneElement(entry) })
    setActiveTab('general')
    setAuthSelection([])
    setAuthEditor(null)
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<PortalEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this GlobalProtect portal will be lost on close.' : '当前 GlobalProtect 门户的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const openAuthCreate = (): void => {
    setAuthEditor({ index: null, row: emptyAuthRow(authProfiles) })
    setAuthError('')
  }
  const openAuthEdit = (index: number): void => {
    if (!editor) return
    const row = editor.clientAuthRows[index]
    setAuthEditor({ index, row: { ...row, entry: row.entry ? cloneElement(row.entry) : null } })
    setAuthError('')
  }
  const cloneAuth = (): void => {
    if (!editor || authSelection.length !== 1) return
    const source = editor.clientAuthRows[authSelection[0]]
    const name = uniqueCopyName(source.name, editor.clientAuthRows.map((row) => row.name).filter(Boolean), 31)
    setAuthEditor({ index: null, row: { ...source, name, originalName: '', entry: source.entry ? cloneElement(source.entry) : null } })
    setAuthError('')
  }
  const closeAuthEditor = (): void => {
    setAuthEditor(null)
    setAuthError('')
  }
  const saveAuthEditor = (): void => {
    if (!editor || !authEditor) return
    const row = authEditor.row
    const name = row.name.trim()
    if (!name) {
      setAuthError(isEnglish ? 'Enter a name.' : '请输入名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 31) {
      setAuthError(isEnglish ? 'Name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.clientAuthRows.some((item, index) => index !== authEditor.index && item.name.toLowerCase() === name.toLowerCase())) {
      setAuthError(isEnglish ? `An authentication entry named “${name}” already exists.` : `已存在同名认证配置“${name}”。`)
      return
    }
    if (!row.authProfile.trim()) {
      setAuthError(isEnglish ? 'Select an Authentication Profile.' : '请选择认证配置文件。')
      return
    }
    if (authProfiles.length > 0 && !authProfiles.includes(row.authProfile)) {
      setAuthError(isEnglish ? `Authentication Profile “${row.authProfile}” was not found on this device.` : `未在设备上找到认证配置文件“${row.authProfile}”。`)
      return
    }
    if ((row.authMessage ?? '').length > 256) {
      setAuthError(isEnglish ? 'Authentication Message can be up to 256 characters.' : '认证消息最多 256 个字符。')
      return
    }
    const nextRow = { ...row, name, originalName: authEditor.index === null ? '' : editor.clientAuthRows[authEditor.index].originalName }
    const nextRows = authEditor.index === null
      ? [...editor.clientAuthRows, nextRow]
      : editor.clientAuthRows.map((item, index) => index === authEditor.index ? nextRow : item)
    updateEditor({ clientAuthRows: nextRows })
    setAuthEditor(null)
    setAuthError('')
    setAuthSelection([])
  }
  const removeAuth = (): void => {
    if (!editor || authSelection.length === 0) return
    updateEditor({ clientAuthRows: editor.clientAuthRows.filter((_, index) => !authSelection.includes(index)) })
    setAuthSelection([])
    setAuthEditor(null)
  }
  const moveAuth = (direction: -1 | 1): void => {
    if (!editor || authSelection.length !== 1) return
    const from = authSelection[0]
    const to = from + direction
    if (to < 0 || to >= editor.clientAuthRows.length) return
    const next = [...editor.clientAuthRows]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    updateEditor({ clientAuthRows: next })
    setAuthSelection([to])
  }
  const toggleAuthSelection = (index: number, checked: boolean): void => {
    setAuthSelection((current) => checked ? [...new Set([...current, index])] : current.filter((item) => item !== index))
  }

  const requiredMissing = (candidate: PortalEditor): boolean => !candidate.name.trim() || !candidate.localInterface
  const okDisabled = !editor || saving || requiredMissing(editor)

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a portal name.' : '请输入门户名称。')
      return
    }
    if (!validName(name)) {
      setFormError(isEnglish ? 'Portal name must start with a letter, contain up to 31 letters, numbers, dots, underscores or hyphens.' : '门户名称需以字母开头，最多 31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A GlobalProtect portal with this name already exists.' : '已存在同名 GlobalProtect 门户。')
      return
    }
    if (!editor.localInterface) {
      setFormError(isEnglish ? 'Select the interface for the portal.' : '请选择门户的接口。')
      return
    }
    if (interfaces.length > 0 && !interfaces.includes(editor.localInterface)) {
      setFormError(isEnglish ? 'Select an interface that exists on this device.' : '请选择设备上已存在的接口。')
      return
    }
    if (!validLocalIp(editor.localIp.trim())) {
      setFormError(isEnglish ? 'Local IP must include a mask, for example 192.168.240.1/24.' : '本地 IP 需为接口地址并包含掩码，例如 192.168.240.1/24。')
      return
    }
    const authNames = new Set<string>()
    for (const row of editor.clientAuthRows) {
      const rowName = row.name.trim()
      if (!rowName) {
        setFormError(isEnglish ? 'Enter a name for every client authentication entry.' : '请为每条客户端认证配置填写名称。')
        return
      }
      if (authNames.has(rowName.toLowerCase())) {
        setFormError(isEnglish ? `Client authentication entry name “${rowName}” is duplicated.` : `客户端认证配置名称“${rowName}”重复。`)
        return
      }
      authNames.add(rowName.toLowerCase())
      if (!row.authProfile.trim()) {
        setFormError(isEnglish ? `Select an authentication profile for entry “${rowName}”.` : `请为认证配置“${rowName}”选择认证配置文件。`)
        return
      }
      if (authProfiles.length > 0 && !authProfiles.includes(row.authProfile)) {
        setFormError(isEnglish ? `Authentication profile “${row.authProfile}” was not found on this device.` : `未在设备上找到认证配置文件“${row.authProfile}”。`)
        return
      }
      if ((row.authMessage ?? '').length > 256) {
        setFormError(isEnglish ? 'Authentication Message can be up to 256 characters.' : '认证消息最多 256 个字符。')
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `GlobalProtect portal “${name}” created (not yet committed).` : `已创建 GlobalProtect 门户“${name}”（尚未提交）。`
        : isEnglish ? `GlobalProtect portal “${name}” saved (not yet committed).` : `已保存 GlobalProtect 门户“${name}”（尚未提交）。`, 'success')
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
      title: isEnglish ? 'Delete GlobalProtect Portal' : '删除 GlobalProtect 门户',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete GlobalProtect portal “${selectedEntries[0].attributes.name ?? ''}”?` : `确定删除 GlobalProtect 门户“${selectedEntries[0].attributes.name ?? ''}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected GlobalProtect portals?` : `确定删除选中的 ${selectedEntries.length} 个 GlobalProtect 门户吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} GlobalProtect portal(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个 GlobalProtect 门户（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Interface', 'IP', 'SSL/TLS Service Profile', 'Authentication Profile', 'Certificate Profile', 'Info']
    const lines = rows.map(({ name, data, clientConfigs }) => [name, vsysName, data.localInterface, data.localIp, data.sslProfile, [...new Set(data.clientAuthRows.map((row) => row.authProfile).filter(Boolean))].join('; '), data.certProfile, clientConfigs > 0 ? `${clientConfigs} Client Config(s)` : ''].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'global-protect-portals.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 151, render: ({ entry, name }: (typeof rows)[number]) => <button type="button" className="cwui-link" title={name} onClick={(event) => { event.stopPropagation(); openEdit(entry) }}>{name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 151, render: () => vsysName },
    { key: 'interface', label: isEnglish ? 'INTERFACE' : '接口', width: 151, render: ({ data }: (typeof rows)[number]) => data.localInterface || '—' },
    { key: 'ip', label: 'IP', width: 151, render: ({ data }: (typeof rows)[number]) => data.localIp || '—' },
    { key: 'ssl', label: isEnglish ? 'SSL/TLS SERVICE PROFILE' : 'SSL/TLS 服务配置', width: 151, render: ({ data }: (typeof rows)[number]) => data.sslProfile || '—' },
    { key: 'auth', label: isEnglish ? 'AUTHENTICATION PROFILE' : '认证配置文件', width: 151, render: ({ data }: (typeof rows)[number]) => [...new Set(data.clientAuthRows.map((row) => row.authProfile).filter(Boolean))].join('; ') || '—' },
    { key: 'cert', label: isEnglish ? 'CERTIFICATE PROFILE' : '证书配置文件', width: 151, render: ({ data }: (typeof rows)[number]) => data.certProfile || '—' },
    { key: 'info', label: 'INFO', width: 151, render: ({ clientConfigs }: (typeof rows)[number]) => clientConfigs > 0 ? (isEnglish ? `${clientConfigs} Client Config(s)` : `${clientConfigs} 条客户端配置`) : '' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'ticket', label: isEnglish ? 'Generate Ticket' : '生成票据', icon: <Ticket size={14} />, onClick: () => {}, disabled: true },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  const interfaceOptions = useMemo(() => [...new Set([editor?.localInterface, ...interfaces].filter((value): value is string => Boolean(value)))], [editor?.localInterface, interfaces])
  const sslOptions = useMemo(() => [...new Set([editor?.sslProfile, ...sslProfiles].filter((value): value is string => Boolean(value)))], [editor?.sslProfile, sslProfiles])
  const authOptions = useMemo(() => [...new Set([authEditor?.row.authProfile, ...authProfiles].filter((value): value is string => Boolean(value)))], [authEditor?.row.authProfile, authProfiles])

  const generalTab = editor ? (
    <>
      <CwFormRow label={isEnglish ? 'Name' : '名称'}>
        <input id="cw-gp-portal-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
      </CwFormRow>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Network Settings' : '网络设置'}</legend>
        <CwFormRow label={isEnglish ? 'Interface' : '接口'}>
          <select id="cw-gp-portal-interface" className={`cwui-select ${!editor.localInterface ? 'is-invalid' : ''}`} value={editor.localInterface} onChange={(event) => updateEditor({ localInterface: event.target.value })}>
            <option value="" />
            {interfaceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'IP Address Type' : 'IP 地址类型'}>
          <select id="cw-gp-portal-ipfamily" className="cwui-select" value={editor.ipFamily} onChange={(event) => updateEditor({ ipFamily: event.target.value })}>
            {IP_FAMILIES.map((item) => <option key={item.value} value={item.value}>{isEnglish ? item.en : item.zh}</option>)}
          </select>
        </CwFormRow>
        <CwFormRow label={editor.ipFamily === 'ipv6' ? (isEnglish ? 'IPv6 Address' : 'IPv6 地址') : isEnglish ? 'IPv4 Address' : 'IPv4 地址'}>
          <select id="cw-gp-portal-ip" className="cwui-select" value={editor.localIp} onChange={(event) => updateEditor({ localIp: event.target.value })}>
            <option value="">{isEnglish ? 'None' : '无'}</option>
            {editor.localIp ? <option value={editor.localIp}>{editor.localIp}</option> : null}
          </select>
        </CwFormRow>
      </fieldset>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Appearance' : '外观'}</legend>
        <CwFormRow label={isEnglish ? 'Portal Login Page' : '门户登录页面'}>
          <select id="cw-gp-portal-login-page" className="cwui-select" value={editor.customLoginPage === 'factory-default' ? '' : editor.customLoginPage} onChange={(event) => updateEditor({ customLoginPage: event.target.value })}>
            {pageOptions(editor.customLoginPage).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Portal Landing Page' : '门户着陆页面'}>
          <select id="cw-gp-portal-home-page" className="cwui-select" value={editor.customHomePage === 'factory-default' ? '' : editor.customHomePage} onChange={(event) => updateEditor({ customHomePage: event.target.value })}>
            {pageOptions(editor.customHomePage).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'App Help Page' : '应用帮助页面'}>
          <select id="cw-gp-portal-help-page" className="cwui-select" value={editor.customHelpPage === 'factory-default' ? '' : editor.customHelpPage} onChange={(event) => updateEditor({ customHelpPage: event.target.value })}>
            {pageOptions(editor.customHelpPage).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </CwFormRow>
      </fieldset>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Log Settings' : '日志设置'}</legend>
        <CwFormRow label="">
          <label className="cwui-check"><input type="checkbox" checked={editor.logSuccess} onChange={(event) => updateEditor({ logSuccess: event.target.checked })} /><span>{isEnglish ? 'Log Successful SSL Handshake' : '记录成功 SSL 握手'}</span></label>
        </CwFormRow>
        <CwFormRow label="">
          <label className="cwui-check"><input type="checkbox" checked={editor.logFail} onChange={(event) => updateEditor({ logFail: event.target.checked })} /><span>{isEnglish ? 'Log Unsuccessful SSL Handshake' : '记录失败 SSL 握手'}</span></label>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Log Forwarding' : '日志转发'}>
          <select id="cw-gp-portal-log-forwarding" className="cwui-select" value={editor.logSetting} onChange={(event) => updateEditor({ logSetting: event.target.value })}>
            <option value="">{isEnglish ? 'None' : '无'}</option>
            {editor.logSetting ? <option value={editor.logSetting}>{editor.logSetting}</option> : null}
          </select>
        </CwFormRow>
      </fieldset>
    </>
  ) : null

  const authenticationTab = editor ? (
    <>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Server Authentication' : '服务器认证'}</legend>
        <CwFormRow label={isEnglish ? 'SSL/TLS Service Profile' : 'SSL/TLS 服务配置'}>
          <select id="cw-gp-portal-ssl" className="cwui-select" value={editor.sslProfile} onChange={(event) => updateEditor({ sslProfile: event.target.value })}>
            <option value="">{isEnglish ? 'None' : '无'}</option>
            {sslOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Certificate Profile' : '证书配置文件'}>
          <input id="cw-gp-portal-cert" className="cwui-input" value={editor.certProfile} spellCheck={false} onChange={(event) => updateEditor({ certProfile: event.target.value })} />
        </CwFormRow>
      </fieldset>
      <div className="cwui-section-title">{isEnglish ? 'Client Authentication' : '客户端认证'}</div>
      <div className="cwui-auth-grid-wrap">
        <table className="cwui-auth-grid">
          <thead>
            <tr>
              <th className="cwui-check-head" />
              <th>{isEnglish ? 'NAME' : '名称'}</th>
              <th>OS</th>
              <th>{isEnglish ? 'AUTHENTICATION PROFILE' : '认证配置文件'}</th>
              <th>{isEnglish ? 'AUTO RETRIEVE PASSCODE' : '自动获取动态口令'}</th>
              <th>{isEnglish ? 'USE DEFAULT BROWSER' : '使用默认浏览器'}</th>
              <th>{isEnglish ? 'USERNAME LABEL' : '用户名标签'}</th>
              <th>{isEnglish ? 'PASSWORD LABEL' : '密码标签'}</th>
              <th>{isEnglish ? 'AUTHENTICATION MESSAGE' : '认证消息'}</th>
              <th>{isEnglish ? 'ALLOW AUTHENTICATION WITH USER CREDENTIALS OR CLIENT CERTIFICATE' : '允许用户凭据或客户端证书认证'}</th>
            </tr>
          </thead>
          <tbody>
            {editor.clientAuthRows.length === 0 ? (
              <tr><td colSpan={10} className="cwui-auth-empty" /></tr>
            ) : editor.clientAuthRows.map((row, index) => (
              <tr key={`${row.originalName}-${index}`} className={authSelection.includes(index) ? 'is-selected' : undefined}>
                <td className="cwui-check-cell"><input type="checkbox" className="cwui-row-check" checked={authSelection.includes(index)} onChange={(event) => toggleAuthSelection(index, event.target.checked)} /></td>
                <td><button type="button" className="cwui-link" onClick={() => openAuthEdit(index)}>{row.name}</button></td>
                <td>{row.os}</td>
                <td>{row.authProfile}</td>
                <td>{row.autoRetrievePasscode ? (isEnglish ? 'Yes' : '是') : ''}</td>
                <td>{row.useDefaultBrowser ? (isEnglish ? 'Yes' : '是') : ''}</td>
                <td>{row.usernameLabel ?? ''}</td>
                <td>{row.passwordLabel ?? ''}</td>
                <td>{row.authMessage ?? ''}</td>
                <td>{row.credentialOrCert === 'yes' ? (isEnglish ? 'Yes' : '是') : (isEnglish ? 'No' : '否')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <CwActionBar actions={[
        { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openAuthCreate },
        { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: removeAuth, disabled: authSelection.length === 0 },
        { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneAuth, disabled: authSelection.length !== 1 },
        { key: 'up', label: isEnglish ? 'Move Up' : '上移', icon: <ArrowUp size={14} />, onClick: () => moveAuth(-1), disabled: authSelection.length !== 1 || authSelection[0] === 0 },
        { key: 'down', label: isEnglish ? 'Move Down' : '下移', icon: <ArrowDown size={14} />, onClick: () => moveAuth(1), disabled: authSelection.length !== 1 || authSelection[0] === editor.clientAuthRows.length - 1 }
      ]} />
    </>
  ) : null

  const placeholderTab = (label: PortalTab): JSX.Element => {
    const tab = TABS.find((item) => item.key === label)
    return (
      <div className="cwui-vtab-placeholder">
        {isEnglish
          ? `The ${tab?.en ?? ''} tab has not been migrated to the classic WebUI layout yet. Existing values are preserved when saving.`
          : `“${tab?.zh ?? ''}”页签尚未迁移到经典 WebUI 布局；保存时会保留已有配置。`}
      </div>
    )
  }

  return (
    <div className="cwui-page cwui-gpportal-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：GlobalProtect 门户编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load GlobalProtect portals: ' : 'GlobalProtect 门户读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'GlobalProtect Portal Configuration' : 'GlobalProtect 门户配置'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={800}
        >
          <div className="cwui-gpportal-dialog">
            <div className="cwui-vtabs">
              <div className="cwui-vtab-list" role="tablist">
                {TABS.map((tab) => (
                  <button key={tab.key} type="button" role="tab" aria-selected={activeTab === tab.key} className={`cwui-vtab ${activeTab === tab.key ? 'is-active' : ''}`} onClick={() => { setActiveTab(tab.key); setAuthSelection([]) }}>{isEnglish ? tab.en : tab.zh}</button>
                ))}
              </div>
              <div className="cwui-vtab-content">
                {activeTab === 'general' ? <div className="cwui-form">{generalTab}</div> : null}
                {activeTab === 'authentication' ? <div className="cwui-form">{authenticationTab}</div> : null}
                {activeTab === 'data' || activeTab === 'agent' || activeTab === 'clientless' || activeTab === 'satellite' ? placeholderTab(activeTab) : null}
                {formError ? <div className="cwui-form-error">{formError}</div> : null}
              </div>
            </div>
          </div>
        </CwDialog>
      ) : null}
      {authEditor ? (
        <CwDialog
          title={isEnglish ? 'Client Authentication' : '客户端认证'}
          isEnglish={isEnglish}
          onCancel={closeAuthEditor}
          onConfirm={saveAuthEditor}
          confirmDisabled={!authEditor.row.name.trim() || !authEditor.row.authProfile || !authEditor.row.os}
          width={600}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-gp-auth-name" className={`cwui-input ${!authEditor.row.name.trim() ? 'is-invalid' : ''}`} value={authEditor.row.name} maxLength={31} spellCheck={false} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, name: event.target.value } })} />
            </CwFormRow>
            <CwFormRow label="OS">
              <select id="cw-gp-auth-os" className="cwui-select" value={authEditor.row.os} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, os: event.target.value } })}>
                {[...new Set([...GP_OS_OPTIONS, authEditor.row.os].filter(Boolean))].map((os) => <option key={os} value={os}>{os}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Authentication Profile' : '认证配置文件'}>
              <select id="cw-gp-auth-profile" className={`cwui-select ${!authEditor.row.authProfile ? 'is-invalid' : ''}`} value={authEditor.row.authProfile} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, authProfile: event.target.value } })}>
                <option value="" />
                {authOptions.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label="">
              <label className="cwui-check"><input type="checkbox" checked={authEditor.row.autoRetrievePasscode} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, autoRetrievePasscode: event.target.checked } })} /><span>{isEnglish ? 'Automatically retrieve passcode from SoftToken application' : '自动从 SoftToken 应用获取动态口令'}</span></label>
            </CwFormRow>
            <CwFormRow label="">
              <label className="cwui-check"><input type="checkbox" checked={authEditor.row.useDefaultBrowser} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, useDefaultBrowser: event.target.checked } })} /><span>{isEnglish ? 'Use default browser' : '使用默认浏览器'}</span></label>
            </CwFormRow>
            <div className="cwui-section-title">{isEnglish ? 'GlobalProtect App Login Screen' : 'GlobalProtect 应用登录界面'}</div>
            <CwFormRow label={isEnglish ? 'Username Label' : '用户名标签'}>
              <input className="cwui-input" value={authEditor.row.usernameLabel ?? ''} maxLength={31} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, usernameLabel: event.target.value } })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Password Label' : '密码标签'}>
              <input className="cwui-input" value={authEditor.row.passwordLabel ?? ''} maxLength={31} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, passwordLabel: event.target.value } })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Authentication Message' : '认证消息'}>
              <input className="cwui-input" value={authEditor.row.authMessage ?? ''} maxLength={256} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, authMessage: event.target.value } })} />
            </CwFormRow>
            <div className="cwui-form-note">{isEnglish ? 'Authentication message can be up to 256 characters.' : '认证消息最多 256 个字符。'}</div>
            <CwFormRow label="">
              <label className="cwui-check"><input type="checkbox" checked={authEditor.row.credentialOrCert === 'yes'} onChange={(event) => setAuthEditor({ ...authEditor, row: { ...authEditor.row, credentialOrCert: event.target.checked ? 'yes' : 'no' } })} /><span>{isEnglish ? 'Allow Authentication with User Credentials OR Client Certificate' : '允许使用用户凭据或客户端证书进行认证'}</span></label>
            </CwFormRow>
            {authError ? <div className="cwui-form-error">{authError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
