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
type CreateState = { mode: 'add' | 'clone'; name: string; type: string } | null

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
    setCreateState({
      mode,
      name: mode === 'clone' && source ? uniqueCopyName(source.name, rows.map((row) => row.name), 63) : '',
      type: mode === 'clone' && source ? (AUTH_METHODS.includes(source.method) ? source.method : 'none') : 'none'
    })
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
      const entry = source ? cloneElement(source.entry) : emptyElement('entry', { name })
      entry.attributes.name = name
      if (!source) {
        const method = emptyElement('method')
        method.children.push(emptyElement(AUTH_METHODS.includes(createState.type) ? createState.type : 'none'))
        entry.children.push(method)
      }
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
          width={520}
          help={false}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-authprofile-name" className="cwui-input" value={createState.name} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => setCreateState((current) => current ? { ...current, name: event.target.value } : current)} />
            </CwFormRow>
            {createState.mode === 'add' ? (
              <CwFormRow label={isEnglish ? 'Type' : '类型'}>
                <select id="cw-authprofile-type" className="cwui-select" value={createState.type} onChange={(event) => setCreateState((current) => current ? { ...current, type: event.target.value } : current)}>
                  {AUTH_METHODS.map((method) => <option key={method} value={method}>{method === 'none' ? (isEnglish ? 'None' : '无') : method === 'local-database' ? (isEnglish ? 'Local Database' : '本地数据库') : method === 'saml-idp' ? 'SAML' : method === 'tacplus' ? 'TACACS+' : method.toUpperCase()}</option>)}
                </select>
              </CwFormRow>
            ) : (
              <div className="cwui-form-note">{isEnglish ? 'Copies all settings from the selected profile.' : '将复制所选配置文件的全部设置。'}</div>
            )}
            <div className="cwui-form-note">{isEnglish ? 'After creation the full profile editor opens so you can configure the method-specific fields.' : '创建后将打开完整配置文件编辑器，可继续配置具体认证方式字段。'}</div>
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
