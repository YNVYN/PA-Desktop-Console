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
import { generatePanosPhash } from './ClassicLocalUsersPage'
import './classic/cwui.css'
import './ClassicDeviceAdmin.css'

const BASE = '/config/mgt-config/users'
const STEPS: PathStep[] = [{ key: 'mgt-config' }, { key: 'users' }]
const AUTH_STEPS: PathStep[] = [{ key: 'shared' }, { key: 'authentication-profile' }]
const PASSWORD_STEPS: PathStep[] = [{ key: 'mgt-config' }, { key: 'password-profile' }]
const ROLE_PREDEFINED_STEPS: PathStep[] = [{ key: 'predefined' }, { key: 'admin-role' }]
const ROLE_SHARED_STEPS: PathStep[] = [{ key: 'shared' }, { key: 'admin-role' }]

type AdminRow = {
  entry: XmlElement
  key: string
  name: string
  description: string
  authenticationProfile: string
  passwordProfile: string
  clientCertOnly: boolean
  publicKey: string
  roleLabel: string
  roleToken: string
}
type AdminEditor = {
  isNew: boolean
  originalName: string
  entry: XmlElement | null
  name: string
  description: string
  authenticationProfile: string
  passwordProfile: string
  clientCertOnly: boolean
  publicKey: string
  usePublicKey: boolean
  roleToken: string
  roleLabel: string
  password: string
  confirm: string
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return (childOf(parent, tag)?.text ?? '').trim()
}
function readYes(parent: XmlElement | null | undefined, tag: string): boolean {
  return ['yes', 'true', '1'].includes(textOf(parent, tag).toLowerCase())
}
function readMembers(parent: XmlElement | null | undefined, tag: string): string[] {
  return (childOf(parent, tag)?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
}
function parseRole(entry: XmlElement): { token: string; label: string } {
  const roleBased = childOf(childOf(entry, 'permissions'), 'role-based')
  if (!roleBased) return { token: 'keep', label: '—' }
  if (readYes(roleBased, 'superuser')) return { token: 'superuser', label: 'Superuser' }
  if (readYes(roleBased, 'superreader')) return { token: 'superreader', label: 'Super Reader' }
  const admins = readMembers(roleBased, 'deviceadmin')
  if (admins.length === 1) return { token: `deviceadmin:${admins[0]}`, label: admins[0] }
  if (admins.length > 1) return { token: 'keep', label: admins.join(', ') }
  const readers = readMembers(roleBased, 'devicereader')
  if (readers.length === 1) return { token: `devicereader:${readers[0]}`, label: `${readers[0]} (read only)` }
  if (readers.length > 1) return { token: 'keep', label: readers.join(', ') }
  const custom = textOf(childOf(roleBased, 'custom'), 'profile')
  if (custom) return { token: `custom:${custom}`, label: custom }
  return { token: 'keep', label: '—' }
}
function parseNames(raw: string, steps: PathStep[]): string[] {
  const node = parseConfigResponse(raw, steps)
  return [...new Set((node?.children ?? []).filter((child) => child.tag === 'entry' && child.attributes.name).map((child) => child.attributes.name ?? ''))].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
}

export function ClassicAdministratorsPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const [rows, setRows] = useState<AdminRow[]>([])
  const [authProfiles, setAuthProfiles] = useState<string[]>([])
  const [passwordProfiles, setPasswordProfiles] = useState<string[]>([])
  const [roleProfiles, setRoleProfiles] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<AdminEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const empty = (failure: unknown) => { if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }; throw failure }
        const [usersResult, authResult, passwordResult, predefResult, sharedResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE })).catch(empty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/authentication-profile' })).catch(empty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/mgt-config/password-profile' })).catch(empty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/predefined/admin-role' })).catch(empty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/admin-role' })).catch(empty)
        ])
        if (cancelled) return
        const node = parseConfigResponse(usersResult.raw, STEPS)
        const parsed = (node?.children ?? [])
          .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((entry) => {
            const role = parseRole(entry)
            return {
              entry,
              key: entry.attributes.name ?? '',
              name: entry.attributes.name ?? '',
              description: textOf(entry, 'description'),
              authenticationProfile: textOf(entry, 'authentication-profile'),
              passwordProfile: textOf(entry, 'password-profile'),
              clientCertOnly: readYes(entry, 'client-certificate-only'),
              publicKey: textOf(entry, 'public-key'),
              roleToken: role.token,
              roleLabel: role.label
            }
          })
        setRows(parsed.sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true })))
        setAuthProfiles(parseNames(authResult.raw, AUTH_STEPS))
        setPasswordProfiles(parseNames(passwordResult.raw, PASSWORD_STEPS))
        setRoleProfiles([...new Set([...parseNames(predefResult.raw, ROLE_PREDEFINED_STEPS), ...parseNames(sharedResult.raw, ROLE_SHARED_STEPS)])].filter((name) => name !== 'installeradmin'))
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
    return rows.filter((row) => !needle || [row.name, row.description, row.authenticationProfile, row.roleLabel].join(' ').toLowerCase().includes(needle))
  }, [query, rows])
  const selectedRows = useMemo(() => visibleRows.filter((row) => selectedKeys.includes(row.key)), [selectedKeys, visibleRows])
  const hasSelection = selectedRows.length > 0
  const roleOptions = useMemo(() => [
    { value: 'superuser', label: isEnglish ? 'Superuser' : '超级用户' },
    { value: 'superreader', label: isEnglish ? 'Super Reader' : '超级只读用户' },
    ...roleProfiles.map((name) => ({ value: `deviceadmin:${name}`, label: name }))
  ], [isEnglish, roleProfiles])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', entry: null, name: '', description: '', authenticationProfile: '', passwordProfile: '', clientCertOnly: false, publicKey: '', usePublicKey: false, roleToken: 'superuser', roleLabel: 'Superuser', password: '', confirm: '' })
    setFormError('')
  }
  const openEdit = (row: AdminRow): void => {
    setEditor({ isNew: false, originalName: row.name, entry: cloneElement(row.entry), name: row.name, description: row.description, authenticationProfile: row.authenticationProfile, passwordProfile: row.passwordProfile, clientCertOnly: row.clientCertOnly, publicKey: row.publicKey, usePublicKey: Boolean(row.publicKey), roleToken: row.roleToken, roleLabel: row.roleLabel, password: '', confirm: '' })
    setFormError('')
  }
  const updateEditor = (patch: Partial<AdminEditor>): void => { setEditor((current) => (current ? { ...current, ...patch } : current)); setFormError('') }
  const requestClose = (): void => { if (saving) return; setEditor(null); setFormError('') }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) { setFormError(isEnglish ? 'Enter an administrator name.' : '请输入管理员名称。'); return }
    if (!/^[A-Za-z0-9._@-]{1,63}$/.test(name)) { setFormError(isEnglish ? 'Name may contain up to 63 letters, digits, dots, underscores, @ or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线、@ 和短横线。'); return }
    if (editor.isNew && rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setFormError(isEnglish ? 'An administrator with this name already exists.' : '已存在同名管理员。'); return }
    if (editor.password !== editor.confirm) { setFormError(isEnglish ? 'The passwords do not match.' : '两次输入的密码不一致。'); return }
    if (editor.isNew && !editor.password) { setFormError(isEnglish ? 'Enter a password.' : '请输入密码。'); return }
    if (editor.usePublicKey && !editor.publicKey.trim()) { setFormError(isEnglish ? 'Enter the public key.' : '请输入公钥。'); return }
    if (editor.isNew && !editor.roleToken) { setFormError(isEnglish ? 'Select an administrator role.' : '请选择管理员角色。'); return }
    setSaving(true)
    setFormError('')
    try {
      const entry = editor.isNew ? emptyElement('entry', { name }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
      entry.attributes.name = name
      const setText = (tag: string, value: string): void => {
        entry.children = entry.children.filter((child) => child.tag !== tag)
        if (value.trim()) { const node = emptyElement(tag); node.text = value.trim(); entry.children.push(node) }
      }
      setText('description', editor.description)
      setText('authentication-profile', editor.authenticationProfile)
      setText('password-profile', editor.passwordProfile)
      entry.children = entry.children.filter((child) => child.tag !== 'client-certificate-only')
      if (editor.clientCertOnly) { const node = emptyElement('client-certificate-only'); node.text = 'yes'; entry.children.push(node) }
      setText('public-key', editor.usePublicKey ? editor.publicKey : '')
      if (editor.password) {
        const phash = await generatePanosPhash(name, editor.password)
        setText('phash', phash)
      } else if (editor.isNew) {
        throw new Error(isEnglish ? 'A password is required for a new administrator.' : '新管理员必须设置密码。')
      }
      if (editor.roleToken && (editor.isNew || editor.roleToken !== (rows.find((row) => row.key === editor.originalName)?.roleToken ?? 'keep'))) {
        const permissions = emptyElement('permissions')
        const roleBased = emptyElement('role-based')
        if (editor.roleToken === 'superuser') roleBased.children.push(emptyElement('superuser'))
        else if (editor.roleToken === 'superreader') roleBased.children.push(emptyElement('superreader'))
        else if (editor.roleToken.startsWith('deviceadmin:')) {
          const role = emptyElement('deviceadmin')
          const member = emptyElement('member')
          member.text = editor.roleToken.slice('deviceadmin:'.length)
          role.children.push(member)
          roleBased.children.push(role)
        } else if (editor.roleToken.startsWith('custom:')) {
          const custom = emptyElement('custom')
          const profile = emptyElement('profile')
          profile.text = editor.roleToken.slice('custom:'.length)
          custom.children.push(profile)
          roleBased.children.push(custom)
        }
        if (roleBased.children.some((child) => child.tag === 'superuser' || child.tag === 'superreader')) {
          for (const child of roleBased.children) {
            if (child.tag === 'superuser' || child.tag === 'superreader') child.text = 'yes'
          }
        }
        permissions.children.push(roleBased)
        entry.children = entry.children.filter((child) => child.tag !== 'permissions')
        entry.children.push(permissions)
      }
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: BASE, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${BASE}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? (isEnglish ? `Administrator “${name}” created (not yet committed).` : `已创建管理员“${name}”（尚未提交）。`)
        : (isEnglish ? `Administrator “${name}” saved (not yet committed).` : `已保存管理员“${name}”（尚未提交）。`), 'success')
      setEditor(null)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally { setSaving(false) }
  }

  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const self = selectedRows.filter((row) => row.name === session.username)
    const targets = selectedRows.filter((row) => row.name !== session.username)
    if (targets.length === 0) { notify(isEnglish ? 'The currently signed-in administrator cannot be deleted here.' : '不能在此删除当前登录的管理员。', 'error'); return }
    const ok = await confirm({
      title: isEnglish ? 'Delete Administrator' : '删除管理员',
      message: targets.length === 1
        ? (isEnglish ? `Delete administrator “${targets[0].name}”?` : `确定删除管理员“${targets[0].name}”吗？`)
        : (isEnglish ? `Delete ${targets.length} selected administrators?` : `确定删除选中的 ${targets.length} 个管理员吗？`),
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', ...(self.length ? ['The signed-in administrator was skipped.'] : [])] : ['删除会写入候选配置，提交后生效。', ...(self.length ? ['当前登录的管理员已跳过。'] : [])],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of targets) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `${targets.length} administrator(s) deleted (not yet committed).` : `已删除 ${targets.length} 个管理员（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Role', 'Authentication Profile', 'Description', 'Password Profile', 'Client Certificate Authentication (Web)', 'Public Key Authentication (SSH)', 'Profile', 'Locked User']
    const lines = visibleRows.map((row) => [row.name, row.roleLabel, row.authenticationProfile, row.description, row.passwordProfile, row.clientCertOnly ? 'Yes' : 'No', row.publicKey ? 'Yes' : 'No', '', ''].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'administrators.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 150, render: (row: AdminRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'role', label: isEnglish ? 'ROLE' : '角色', width: 150, render: (row: AdminRow) => row.roleLabel },
    { key: 'auth', label: isEnglish ? 'AUTHENTICATION PROFILE' : '身份验证配置文件', width: 190, render: (row: AdminRow) => row.authenticationProfile || '—' },
    { key: 'description', label: isEnglish ? 'DESCRIPTION' : '描述', width: 220, render: (row: AdminRow) => row.description || '—' },
    { key: 'passwordProfile', label: isEnglish ? 'PASSWORD PROFILE' : '密码配置文件', width: 160, render: (row: AdminRow) => row.passwordProfile || '—' },
    { key: 'clientCert', label: isEnglish ? 'CLIENT CERTIFICATE AUTHENTICATION (WEB)' : '客户端证书认证（Web）', width: 150, render: (row: AdminRow) => row.clientCertOnly ? (isEnglish ? 'Yes' : '是') : '—' },
    { key: 'publicKey', label: isEnglish ? 'PUBLIC KEY AUTHENTICATION (SSH)' : '公钥认证（SSH）', width: 150, render: (row: AdminRow) => row.publicKey ? (isEnglish ? 'Yes' : '是') : '—' },
    { key: 'profile', label: isEnglish ? 'PROFILE' : '配置文件', width: 100, render: () => '—' },
    { key: 'locked', label: isEnglish ? 'LOCKED USER' : '锁定用户', width: 100, render: () => '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]
  const includeCurrent = (options: string[], current: string): string[] => current && !options.includes(current) ? [current, ...options] : options

  return (
    <div className="cwui-page cwui-administrators-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：管理员编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load administrators: ' : '管理员读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={visibleRows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={visibleRows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'Administrator' : '管理员'}
          isEnglish={isEnglish}
          onCancel={requestClose}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          help={false}
          width={650}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-admin-name" className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Description' : '描述'}>
              <input id="cw-admin-description" className="cwui-input" value={editor.description} maxLength={1023} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Authentication Profile' : '身份验证配置文件'}>
              <select id="cw-admin-auth" className="cwui-select" value={editor.authenticationProfile} onChange={(event) => updateEditor({ authenticationProfile: event.target.value })}>
                <option value="">{isEnglish ? 'None' : '无'}</option>
                {includeCurrent(authProfiles, editor.authenticationProfile).map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Password Profile' : '密码配置文件'}>
              <select id="cw-admin-password-profile" className="cwui-select" value={editor.passwordProfile} onChange={(event) => updateEditor({ passwordProfile: event.target.value })}>
                <option value="">{isEnglish ? 'None' : '无'}</option>
                {includeCurrent(passwordProfiles, editor.passwordProfile).map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Role' : '角色'}>
              <select id="cw-admin-role" className="cwui-select" value={editor.roleToken} onChange={(event) => updateEditor({ roleToken: event.target.value })}>
                {editor.roleToken === 'keep' ? <option value="keep">{editor.roleLabel || (isEnglish ? 'Keep current permissions' : '保留当前权限')}</option> : null}
                {roleOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                {editor.roleToken && editor.roleToken !== 'keep' && !roleOptions.some((option) => option.value === editor.roleToken) ? <option value={editor.roleToken}>{editor.roleLabel}</option> : null}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Authentication' : '认证'}>
              <label className="cwui-check"><input id="cw-admin-clientcert" type="checkbox" checked={editor.clientCertOnly} onChange={(event) => updateEditor({ clientCertOnly: event.target.checked })} /><span>{isEnglish ? 'Use only client certificate authentication (Web)' : '仅使用客户端证书认证（Web）'}</span></label>
              <label className="cwui-check"><input id="cw-admin-use-publickey" type="checkbox" checked={editor.usePublicKey} onChange={(event) => updateEditor({ usePublicKey: event.target.checked })} /><span>{isEnglish ? 'Use Public Key Authentication (SSH)' : '使用公钥认证（SSH）'}</span></label>
            </CwFormRow>
            {editor.usePublicKey ? (
              <CwFormRow label={isEnglish ? 'Public Key' : '公钥'}>
                <textarea id="cw-admin-publickey" className="cwui-input cwui-textarea" value={editor.publicKey} spellCheck={false} rows={3} onChange={(event) => updateEditor({ publicKey: event.target.value })} />
              </CwFormRow>
            ) : null}
            <CwFormRow label={isEnglish ? 'Password' : '密码'}>
              <input id="cw-admin-password" type="password" className="cwui-input" value={editor.password} maxLength={255} autoComplete="new-password" placeholder={editor.isNew ? undefined : (isEnglish ? 'Leave blank to keep current password' : '留空保持当前密码')} onChange={(event) => updateEditor({ password: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Confirm Password' : '确认密码'}>
              <input id="cw-admin-confirm" type="password" className="cwui-input" value={editor.confirm} maxLength={255} autoComplete="new-password" onChange={(event) => updateEditor({ confirm: event.target.value })} />
            </CwFormRow>
            <div className="cwui-form-note">{isEnglish ? 'Administrator Type: Role Based. Dynamic role assignment is not supported by this classic page.' : '管理员类型：基于角色。此经典页面暂不支持动态角色分配。'}</div>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
