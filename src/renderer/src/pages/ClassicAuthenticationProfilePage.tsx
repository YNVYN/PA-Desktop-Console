import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Copy, FileDown } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement, isMissingNodeError, parseConfigResponse, serializeElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import { ConfigSchemaPage } from './ConfigSchemaPage'
import './classic/cwui.css'
import './ClassicDeviceAdmin.css'

const BASE = '/config/shared/authentication-profile'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'authentication-profile' }]
const AUTH_METHODS = ['none', 'cloud', 'local-database', 'radius', 'ldap', 'kerberos', 'tacplus', 'saml-idp']
const AUTH_METHOD_LABELS: Record<string, { en: string; zh: string }> = {
  none: { en: 'None', zh: '无' },
  cloud: { en: 'Cloud', zh: '云' },
  'local-database': { en: 'Local Database', zh: '本地数据库' },
  radius: { en: 'RADIUS', zh: 'RADIUS' },
  ldap: { en: 'LDAP', zh: 'LDAP' },
  kerberos: { en: 'Kerberos', zh: 'Kerberos' },
  tacplus: { en: 'TACACS+', zh: 'TACACS+' },
  'saml-idp': { en: 'SAML', zh: 'SAML' }
}

type AuthMethodField = {
  name: string
  en: string
  zh: string
  kind: 'text' | 'number' | 'checkbox'
  defaultValue?: string
  /** Nested XML path when the WebUI field is not a direct method child. */
  xmlPath?: string[]
}
const AUTH_METHOD_FIELDS: Record<string, AuthMethodField[]> = {
  none: [],
  cloud: [
    { name: 'region_id', en: 'Region ID', zh: '区域 ID', kind: 'text', xmlPath: ['region', 'region_id'] },
    { name: 'tenant_id', en: 'Tenant ID', zh: '租户 ID', kind: 'text', xmlPath: ['region', 'tenant', 'tenant_id'] },
    { name: 'profile_id', en: 'Profile ID', zh: '配置文件 ID', kind: 'text', xmlPath: ['region', 'tenant', 'profile', 'profile_id'] },
    { name: 'force-mfa', en: 'Force MFA', zh: '强制 MFA', kind: 'checkbox', xmlPath: ['region', 'tenant', 'profile', 'mfa', 'force-mfa'] },
    { name: 'clock-skew', en: 'Clock Skew', zh: '时钟偏差', kind: 'number', defaultValue: '60' }
  ],
  'local-database': [],
  radius: [
    { name: 'server-profile', en: 'Server Profile', zh: '服务器配置文件', kind: 'text' },
    { name: 'checkgroup', en: 'Check Group', zh: '检查组', kind: 'checkbox' }
  ],
  ldap: [
    { name: 'server-profile', en: 'Server Profile', zh: '服务器配置文件', kind: 'text' },
    { name: 'login-attribute', en: 'Login Attribute', zh: '登录属性', kind: 'text' },
    { name: 'passwd-exp-days', en: 'Password Expiry Days', zh: '密码过期天数', kind: 'number', defaultValue: '7' }
  ],
  kerberos: [
    { name: 'server-profile', en: 'Kerberos Server Profile', zh: 'Kerberos 服务器配置文件', kind: 'text' },
    { name: 'realm', en: 'Kerberos Realm', zh: 'Kerberos 域', kind: 'text' }
  ],
  tacplus: [
    { name: 'server-profile', en: 'Server Profile', zh: '服务器配置文件', kind: 'text' },
    { name: 'checkgroup', en: 'Check Group', zh: '检查组', kind: 'checkbox' }
  ],
  'saml-idp': [
    { name: 'server-profile', en: 'Server Profile', zh: '服务器配置文件', kind: 'text' },
    { name: 'enable-single-logout', en: 'Enable Single Logout', zh: '启用单点注销', kind: 'checkbox' },
    { name: 'request-signing-certificate', en: 'Request Signing Certificate', zh: '请求签名证书', kind: 'text' },
    { name: 'certificate-profile', en: 'Certificate Profile', zh: '证书配置文件', kind: 'text' },
    { name: 'attribute-name-username', en: 'Attribute Name Username', zh: '用户名属性', kind: 'text', defaultValue: 'username' },
    { name: 'attribute-name-usergroup', en: 'Attribute Name User Group', zh: '用户组属性', kind: 'text' },
    { name: 'attribute-name-admin-role', en: 'Attribute Name Admin Role', zh: '管理员角色属性', kind: 'text' },
    { name: 'attribute-name-access-domain', en: 'Attribute Name Access Domain', zh: '访问域属性', kind: 'text' }
  ]
}

function defaultMethodFields(type: string): Record<string, string | boolean> {
  const fields = AUTH_METHOD_FIELDS[type] ?? []
  return Object.fromEntries(fields.map((field) => [field.name, field.kind === 'checkbox' ? false : (field.defaultValue ?? '')]))
}

type AuthProfileRow = {
  entry: XmlElement
  key: string
  name: string
  failedAttempts: string
  lockoutTime: string
  allowList: string
  method: string
  serverProfile: string
  factors: string
  others: string
}
type CreateState = {
  mode: 'add' | 'clone'
  name: string
  type: string
  userDomain: string
  usernameModifier: string
  kerberosRealm: string
  kerberosKeytab: string
  failedAttempts: string
  lockoutTime: string
  enableFactors: boolean
  methodFields: Record<string, string | boolean>
} | null

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return (childOf(parent, tag)?.text ?? '').trim()
}
function methodOf(entry: XmlElement): string {
  const method = childOf(entry, 'method')
  return method?.children[0]?.tag ?? '—'
}
function serverProfileOf(entry: XmlElement): string {
  const method = childOf(entry, 'method')
  const branch = method?.children[0]
  return branch ? textOf(branch, 'server-profile') : ''
}
function allowListOf(entry: XmlElement): string {
  return (childOf(entry, 'allow-list')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', ')
}
function factorsOf(entry: XmlElement): string {
  const mfa = childOf(entry, 'multi-factor-auth')
  const factors = childOf(mfa, 'factors')
  return (factors?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean).join(', ')
}

function appendText(parent: XmlElement, tag: string, value: string): void {
  const text = value.trim()
  if (!text) return
  const node = emptyElement(tag)
  node.text = text
  parent.children.push(node)
}

function appendYesNo(parent: XmlElement, tag: string, value: boolean): void {
  appendText(parent, tag, value ? 'yes' : 'no')
}

function appendPathText(parent: XmlElement, path: string[], value: string): void {
  const text = value.trim()
  if (!text || path.length === 0) return
  let current = parent
  for (const key of path.slice(0, -1)) {
    let next = current.children.find((child) => child.tag === key)
    if (!next) {
      next = emptyElement(key)
      current.children.push(next)
    }
    current = next
  }
  appendText(current, path[path.length - 1], text)
}

function appendMembers(parent: XmlElement, tag: string, value: string): void {
  const members = value.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)
  if (members.length === 0) return
  const array = emptyElement(tag)
  array.children.push(...members.map((member) => {
    const node = emptyElement('member')
    node.text = member
    return node
  }))
  parent.children.push(array)
}

function buildNewAuthenticationProfile(state: NonNullable<CreateState>): XmlElement {
  const entry = emptyElement('entry', { name: state.name.trim() })
  if (state.usernameModifier.trim()) appendMembers(entry, 'username-modifier', state.usernameModifier)
  appendText(entry, 'user-domain', state.userDomain)
  if (state.kerberosRealm.trim() || state.kerberosKeytab.trim()) {
    const sso = emptyElement('single-sign-on')
    appendText(sso, 'realm', state.kerberosRealm)
    appendText(sso, 'kerberos-keytab', state.kerberosKeytab)
    entry.children.push(sso)
  }
  if (state.failedAttempts.trim() || state.lockoutTime.trim()) {
    const lockout = emptyElement('lockout')
    appendText(lockout, 'failed-attempts', state.failedAttempts)
    appendText(lockout, 'lockout-time', state.lockoutTime)
    entry.children.push(lockout)
  }
  const method = emptyElement('method')
  const branch = emptyElement(AUTH_METHODS.includes(state.type) ? state.type : 'none')
  for (const field of AUTH_METHOD_FIELDS[state.type] ?? []) {
    const value = state.methodFields[field.name]
    if (field.kind === 'checkbox') {
      if (value === true) appendPathText(branch, field.xmlPath ?? [field.name], 'yes')
    } else if (typeof value === 'string' && value.trim()) {
      appendPathText(branch, field.xmlPath ?? [field.name], value)
    }
  }
  method.children.push(branch)
  entry.children.push(method)
  if (state.enableFactors) {
    const mfa = emptyElement('multi-factor-auth')
    appendText(mfa, 'mfa-enable', 'yes')
    entry.children.push(mfa)
  }
  return entry
}

export function ClassicAuthenticationProfilePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [rows, setRows] = useState<AuthProfileRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [detailName, setDetailName] = useState<string | null>(null)
  const [createState, setCreateState] = useState<CreateState>(null)
  const [createError, setCreateError] = useState('')
  const [createTab, setCreateTab] = useState<'authentication' | 'factors' | 'advanced'>('authentication')
  const [creating, setCreating] = useState(false)

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE })).catch((failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' }
          throw failure
        })
        if (cancelled) return
        const node = parseConfigResponse(result.raw, STEPS)
        setRows((node?.children ?? [])
          .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((entry) => {
            const lockout = childOf(entry, 'lockout')
            return {
              entry,
              key: entry.attributes.name ?? '',
              name: entry.attributes.name ?? '',
              failedAttempts: textOf(lockout, 'failed-attempts'),
              lockoutTime: textOf(lockout, 'lockout-time'),
              allowList: allowListOf(entry),
              method: methodOf(entry),
              serverProfile: serverProfileOf(entry),
              factors: factorsOf(entry),
              others: textOf(entry, 'user-domain')
            }
          })
          .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true })))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setRows([])
        else { setError(messageOf(loadError)); setRows([]) }
      } finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
  }, [reloadKey])

  const visibleRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter((row) => !needle || [row.name, row.method, row.serverProfile, row.others].join(' ').toLowerCase().includes(needle))
  }, [query, rows])
  const selectedRows = useMemo(() => visibleRows.filter((row) => selectedKeys.includes(row.key)), [selectedKeys, visibleRows])
  const hasSelection = selectedRows.length > 0
  const openCreate = (mode: 'add' | 'clone'): void => {
    const source = mode === 'clone' ? selectedRows[0] : null
    if (mode === 'clone' && !source) return
    const type = mode === 'clone' && source ? (AUTH_METHODS.includes(source.method) ? source.method : 'none') : 'none'
    setCreateState({
      mode,
      name: mode === 'clone' && source ? uniqueCopyName(source.name, rows.map((row) => row.name), 63) : '',
      type,
      userDomain: '',
      usernameModifier: '%USERINPUT%',
      kerberosRealm: '',
      kerberosKeytab: '',
      failedAttempts: '',
      lockoutTime: '',
      enableFactors: false,
      methodFields: defaultMethodFields(type)
    })
    setCreateTab('authentication')
    setCreateError('')
  }
  const requestCloseCreate = (): void => { if (creating) return; setCreateState(null); setCreateError('') }
  const createProfile = async (): Promise<void> => {
    if (!createState || creating || offline) return
    const name = createState.name.trim()
    if (!name) { setCreateError(isEnglish ? 'Enter a name.' : '请输入名称。'); return }
    if (!/^[A-Za-z0-9._-]{1,63}$/.test(name)) { setCreateError(isEnglish ? 'Name may contain up to 63 letters, digits, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'); return }
    if (rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setCreateError(isEnglish ? 'An authentication profile with this name already exists.' : '已存在同名身份验证配置文件。'); return }
    const source = createState.mode === 'clone' ? selectedRows[0] : null
    setCreating(true)
    setCreateError('')
    try {
      const entry = source ? cloneElement(source.entry) : buildNewAuthenticationProfile({ ...createState, name })
      entry.attributes.name = name
      await unwrap(window.pa.executeRawApi({ action: 'set', xpath: BASE, element: serializeElement(entry) }))
      notify(isEnglish ? `Authentication profile “${name}” created (not yet committed).` : `已创建身份验证配置文件“${name}”（尚未提交）。`, 'success')
      setCreateState(null)
      setSelectedKeys([])
      reload()
      setDetailName(name)
    } catch (creationError) {
      setCreateError(`${isEnglish ? 'Creation failed: ' : '创建失败：'}${messageOf(creationError)}`)
    } finally { setCreating(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Authentication Profile' : '删除身份验证配置文件',
      message: selectedRows.length === 1
        ? (isEnglish ? `Delete authentication profile “${selectedRows[0].name}”?` : `确定删除身份验证配置文件“${selectedRows[0].name}”吗？`)
        : (isEnglish ? `Delete ${selectedRows.length} selected authentication profiles?` : `确定删除选中的 ${selectedRows.length} 个身份验证配置文件吗？`),
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `${selectedRows.length} authentication profile(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个身份验证配置文件（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Failed Attempts', 'Lockout Time', 'Allow List', 'Authentication', 'Server Profile', 'Authentication Factors', 'Others', 'Locked Users']
    const lines = visibleRows.map((row) => [row.name, 'shared', row.failedAttempts, row.lockoutTime, row.allowList, row.method, row.serverProfile, row.factors, row.others, ''].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'authentication-profiles.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 170, render: (row: AuthProfileRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); setDetailName(row.name) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 110, render: () => 'shared' },
    { key: 'failed', label: isEnglish ? 'FAILED ATTEMPTS (#)' : '失败尝试次数', width: 110, render: (row: AuthProfileRow) => row.failedAttempts || '—' },
    { key: 'lockout', label: isEnglish ? 'LOCKOUT TIME (MIN)' : '锁定时间（分钟）', width: 120, render: (row: AuthProfileRow) => row.lockoutTime || '—' },
    { key: 'allow', label: isEnglish ? 'ALLOW LIST' : '允许列表', width: 180, render: (row: AuthProfileRow) => row.allowList || '—' },
    { key: 'method', label: isEnglish ? 'AUTHENTICATION' : '身份验证', width: 130, render: (row: AuthProfileRow) => row.method },
    { key: 'server', label: isEnglish ? 'SERVER PROFILE' : '服务器配置文件', width: 160, render: (row: AuthProfileRow) => row.serverProfile || '—' },
    { key: 'factors', label: isEnglish ? 'AUTHENTICATION FACTORS' : '认证因素', width: 150, render: (row: AuthProfileRow) => row.factors || '—' },
    { key: 'others', label: isEnglish ? 'OTHERS' : '其他', width: 130, render: (row: AuthProfileRow) => row.others || '—' },
    { key: 'locked', label: isEnglish ? 'LOCKED USERS' : '已锁定用户', width: 100, render: () => '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: () => openCreate('add'), disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: () => openCreate('clone'), disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-authprofile-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：身份验证配置文件编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load authentication profiles: ' : '身份验证配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={visibleRows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={visibleRows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {createState ? (
        <CwDialog
          title={createState.mode === 'clone' ? (isEnglish ? 'Clone Authentication Profile' : '克隆身份验证配置文件') : (isEnglish ? 'Authentication Profile' : '身份验证配置文件')}
          isEnglish={isEnglish}
          onCancel={requestCloseCreate}
          onConfirm={() => void createProfile()}
          confirmDisabled={creating}
          width={680}
          help={false}
        >
          <div className="cwui-form cwui-authprofile-create">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-authprofile-name" className="cwui-input" value={createState.name} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => setCreateState((current) => current ? { ...current, name: event.target.value } : current)} />
            </CwFormRow>
            {createState.mode === 'add' ? (
              <>
                <div className="cwui-dialog-tabs cwui-authprofile-create-tabs" role="tablist">
                  <button type="button" role="tab" aria-selected={createTab === 'authentication'} className={`cwui-dialog-tab ${createTab === 'authentication' ? 'is-active' : ''}`} onClick={() => setCreateTab('authentication')}>{isEnglish ? 'Authentication' : '认证'}</button>
                  <button type="button" role="tab" aria-selected={createTab === 'factors'} className={`cwui-dialog-tab ${createTab === 'factors' ? 'is-active' : ''}`} onClick={() => setCreateTab('factors')}>{isEnglish ? 'Factors' : '因素'}</button>
                  <button type="button" role="tab" aria-selected={createTab === 'advanced'} className={`cwui-dialog-tab ${createTab === 'advanced' ? 'is-active' : ''}`} onClick={() => setCreateTab('advanced')}>{isEnglish ? 'Advanced' : '高级'}</button>
                </div>
                {createTab === 'authentication' ? (
                  <div className="cwui-form">
                    <CwFormRow label={isEnglish ? 'Type' : '类型'}>
                      <select id="cw-authprofile-type" className="cwui-select" value={createState.type} onChange={(event) => {
                        const nextType = event.target.value
                        setCreateState((current) => current ? { ...current, type: nextType, methodFields: defaultMethodFields(nextType) } : current)
                      }}>
                        {AUTH_METHODS.map((method) => <option key={method} value={method}>{isEnglish ? AUTH_METHOD_LABELS[method].en : AUTH_METHOD_LABELS[method].zh}</option>)}
                      </select>
                    </CwFormRow>
                    <CwFormRow label={isEnglish ? 'User Domain' : '用户域'}>
                      <input id="cw-authprofile-user-domain" className="cwui-input" value={createState.userDomain} maxLength={255} spellCheck={false} autoComplete="off" onChange={(event) => setCreateState((current) => current ? { ...current, userDomain: event.target.value } : current)} />
                    </CwFormRow>
                    <CwFormRow label={isEnglish ? 'Username Modifier' : '用户名修饰符'}>
                      <input id="cw-authprofile-username-modifier" className="cwui-input" value={createState.usernameModifier} maxLength={255} spellCheck={false} autoComplete="off" onChange={(event) => setCreateState((current) => current ? { ...current, usernameModifier: event.target.value } : current)} />
                    </CwFormRow>
                    {(AUTH_METHOD_FIELDS[createState.type] ?? []).map((field) => (
                      <CwFormRow key={field.name} label={isEnglish ? field.en : field.zh}>
                        {field.kind === 'checkbox' ? (
                          <label className="cwui-check">
                            <input
                              id={`cw-authprofile-method-${field.name}`}
                              type="checkbox"
                              checked={Boolean(createState.methodFields[field.name])}
                              onChange={(event) => setCreateState((current) => current ? { ...current, methodFields: { ...current.methodFields, [field.name]: event.target.checked } } : current)}
                            />
                            <span>{isEnglish ? field.en : field.zh}</span>
                          </label>
                        ) : (
                          <input
                            id={`cw-authprofile-method-${field.name}`}
                            className="cwui-input"
                            type={field.kind === 'number' ? 'number' : 'text'}
                            value={String(createState.methodFields[field.name] ?? '')}
                            maxLength={255}
                            spellCheck={false}
                            autoComplete="off"
                            onChange={(event) => setCreateState((current) => current ? { ...current, methodFields: { ...current.methodFields, [field.name]: event.target.value } } : current)}
                          />
                        )}
                      </CwFormRow>
                    ))}
                    <fieldset className="cwui-fieldset">
                      <legend>{isEnglish ? 'Single Sign On' : '单点登录'}</legend>
                      <CwFormRow label={isEnglish ? 'Kerberos Realm' : 'Kerberos 域'}>
                        <input id="cw-authprofile-kerberos-realm" className="cwui-input" value={createState.kerberosRealm} maxLength={255} spellCheck={false} autoComplete="off" onChange={(event) => setCreateState((current) => current ? { ...current, kerberosRealm: event.target.value } : current)} />
                      </CwFormRow>
                      <CwFormRow label={isEnglish ? 'Kerberos Keytab' : 'Kerberos Keytab'}>
                        <input id="cw-authprofile-kerberos-keytab" className="cwui-input" value={createState.kerberosKeytab} maxLength={4096} spellCheck={false} autoComplete="off" onChange={(event) => setCreateState((current) => current ? { ...current, kerberosKeytab: event.target.value } : current)} />
                      </CwFormRow>
                    </fieldset>
                  </div>
                ) : null}
                {createTab === 'factors' ? (
                  <div className="cwui-form">
                    <CwFormRow label={isEnglish ? 'Additional Authentication Factors' : '额外身份验证因素'}>
                      <label className="cwui-check">
                        <input id="cw-authprofile-enable-factors" type="checkbox" checked={createState.enableFactors} onChange={(event) => setCreateState((current) => current ? { ...current, enableFactors: event.target.checked } : current)} />
                        <span>{isEnglish ? 'Enable Additional Authentication Factors' : '启用额外身份验证因素'}</span>
                      </label>
                    </CwFormRow>
                    <div className="cwui-form-note">{isEnglish ? 'Additional factor membership can be configured in the full profile editor after creation.' : '创建后可在完整配置文件编辑器中继续配置额外认证因素。'}</div>
                  </div>
                ) : null}
                {createTab === 'advanced' ? (
                  <div className="cwui-form">
                    <CwFormRow label={isEnglish ? 'Failed Attempts' : '失败尝试次数'}>
                      <input id="cw-authprofile-failed-attempts" className="cwui-input" type="number" min={0} max={65535} value={createState.failedAttempts} onChange={(event) => setCreateState((current) => current ? { ...current, failedAttempts: event.target.value } : current)} />
                    </CwFormRow>
                    <CwFormRow label={isEnglish ? 'Lockout Time (min)' : '锁定时间（分钟）'}>
                      <input id="cw-authprofile-lockout-time" className="cwui-input" type="number" min={0} max={65535} value={createState.lockoutTime} onChange={(event) => setCreateState((current) => current ? { ...current, lockoutTime: event.target.value } : current)} />
                    </CwFormRow>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="cwui-form-note">{isEnglish ? 'Copies all settings from the selected profile.' : '将复制所选配置文件的全部设置。'}</div>
            )}
            <div className="cwui-form-note">{isEnglish ? 'After creation the full profile editor opens so you can configure the remaining fields.' : '创建后将打开完整配置文件编辑器，可继续配置其余字段。'}</div>
            {createError ? <div className="cwui-form-error">{createError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
      {detailName ? (
        <CwDialog
          title={isEnglish ? `Authentication Profile — ${detailName}` : `身份验证配置文件 — ${detailName}`}
          isEnglish={isEnglish}
          onCancel={() => setDetailName(null)}
          onConfirm={() => setDetailName(null)}
          width={900}
          footer={<button type="button" className="cwui-btn" onClick={() => setDetailName(null)}>{isEnglish ? 'Close' : '关闭'}</button>}
        >
          <div className="cwui-device-admin-embed">
            <ConfigSchemaPage
              initialSteps={[{ key: 'shared' }, { key: 'authentication-profile' }, { key: 'entry', name: detailName }]}
              rootLabel={isEnglish ? `Authentication Profile — ${detailName}` : `身份验证配置文件 — ${detailName}`}
              embedded
              onSaved={() => { reload(); }}
            />
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
