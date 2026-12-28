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

const SHARED_BASE = '/config/shared/admin-role'
const PREDEFINED_BASE = '/config/predefined/admin-role'
const SHARED_STEPS: PathStep[] = [{ key: 'shared' }, { key: 'admin-role' }]
const PREDEFINED_STEPS: PathStep[] = [{ key: 'predefined' }, { key: 'admin-role' }]

type RoleRow = {
  entry: XmlElement
  key: string
  name: string
  description: string
  role: string
  cliRole: string
  predefined: boolean
}
type CreateState = { mode: 'add' | 'clone'; name: string; template: string } | null

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return (childOf(parent, tag)?.text ?? '').trim()
}
function roleSummary(entry: XmlElement): { role: string; cliRole: string } {
  const role = childOf(entry, 'role')
  return { role: role?.children[0]?.tag ?? '—', cliRole: role?.children[0]?.tag ?? '—' }
}

export function ClassicAdminRolesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [rows, setRows] = useState<RoleRow[]>([])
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
        const empty = (failure: unknown) => { if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }; throw failure }
        const [predefinedResult, sharedResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: PREDEFINED_BASE })).catch(empty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: SHARED_BASE })).catch(empty)
        ])
        if (cancelled) return
        const read = (raw: string, steps: PathStep[], predefined: boolean): RoleRow[] => {
          const node = parseConfigResponse(raw, steps)
          return (node?.children ?? [])
            .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
            .filter((entry) => !(predefined && entry.attributes.name === 'installeradmin'))
            .map((entry) => {
              const summary = roleSummary(entry)
              return {
                entry,
                key: `${predefined ? 'predefined' : 'shared'}:${entry.attributes.name ?? ''}`,
                name: entry.attributes.name ?? '',
                description: textOf(entry, 'description'),
                role: summary.role,
                cliRole: summary.cliRole,
                predefined
              }
            })
        }
        const merged = [...read(predefinedResult.raw, PREDEFINED_STEPS, true), ...read(sharedResult.raw, SHARED_STEPS, false)]
        setRows(merged.sort((left, right) => Number(left.predefined) - Number(right.predefined) || left.name.localeCompare(right.name, undefined, { numeric: true })))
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
    return rows.filter((row) => !needle || [row.name, row.description, row.role].join(' ').toLowerCase().includes(needle))
  }, [query, rows])
  const selectedRows = useMemo(() => visibleRows.filter((row) => selectedKeys.includes(row.key)), [selectedKeys, visibleRows])
  const hasSelection = selectedRows.length > 0
  const templates = useMemo(() => rows.map((row) => row.name), [rows])

  const openDetail = (row: RoleRow): void => {
    if (row.predefined) {
      notify(isEnglish ? 'Predefined admin roles are read-only here. Use Clone to create an editable copy.' : '预定义管理角色在此为只读。请使用“克隆”创建可编辑副本。', 'info')
      return
    }
    setDetailName(row.name)
  }
  const openCreate = (mode: 'add' | 'clone'): void => {
    const source = mode === 'clone' ? selectedRows[0] : rows[0]
    if (!source) { notify(isEnglish ? 'No admin role is available to copy permissions from.' : '没有可用于复制权限的管理角色。', 'error'); return }
    setCreateState({
      mode,
      name: mode === 'clone' ? uniqueCopyName(source.name, rows.map((row) => row.name), 31) : '',
      template: source.name
    })
    setCreateError('')
  }
  const requestCloseCreate = (): void => { if (creating) return; setCreateState(null); setCreateError('') }
  const createRole = async (): Promise<void> => {
    if (!createState || creating || offline) return
    const name = createState.name.trim()
    if (!name) { setCreateError(isEnglish ? 'Enter a name.' : '请输入名称。'); return }
    if (!/^[A-Za-z0-9 ._-]{1,31}$/.test(name)) { setCreateError(isEnglish ? 'Name may contain up to 31 letters, digits, spaces, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、空格、点、下划线、短横线。'); return }
    if (rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) { setCreateError(isEnglish ? 'An admin role with this name already exists.' : '已存在同名管理角色。'); return }
    const source = rows.find((row) => row.name === createState.template)
    if (!source) { setCreateError(isEnglish ? 'Select a template role.' : '请选择模板角色。'); return }
    setCreating(true)
    setCreateError('')
    try {
      const entry = cloneElement(source.entry)
      entry.attributes.name = name
      await unwrap(window.pa.executeRawApi({ action: 'set', xpath: SHARED_BASE, element: serializeElement(entry) }))
      notify(isEnglish ? `Admin role “${name}” created (not yet committed).` : `已创建管理角色“${name}”（尚未提交）。`, 'success')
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
    const shared = selectedRows.filter((row) => !row.predefined)
    const skipped = selectedRows.length - shared.length
    if (shared.length === 0) { notify(isEnglish ? 'Predefined admin roles cannot be deleted here. Clone one to create an editable role.' : '预定义管理角色不能在此删除，请克隆后创建可编辑角色。', 'error'); return }
    const ok = await confirm({
      title: isEnglish ? 'Delete Admin Role' : '删除管理角色',
      message: shared.length === 1
        ? (isEnglish ? `Delete admin role “${shared[0].name}”?` : `确定删除管理角色“${shared[0].name}”吗？`)
        : (isEnglish ? `Delete ${shared.length} selected admin roles?` : `确定删除选中的 ${shared.length} 个管理角色吗？`),
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', ...(skipped ? [`${skipped} predefined role(s) were skipped.`] : [])] : ['删除会写入候选配置，提交后生效。', ...(skipped ? [`已跳过 ${skipped} 个预定义角色。`] : [])],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of shared) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${SHARED_BASE}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `${shared.length} admin role(s) deleted (not yet committed).` : `已删除 ${shared.length} 个管理角色（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) { notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error') }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Description', 'Role', 'CLI Role']
    const lines = visibleRows.map((row) => [row.name, row.description, row.role, row.cliRole].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'admin-roles.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }
  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 240, render: (row: RoleRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openDetail(row) }}>{row.name}</button> },
    { key: 'description', label: isEnglish ? 'DESCRIPTION' : '描述', width: 420, render: (row: RoleRow) => row.description || '—' },
    { key: 'role', label: isEnglish ? 'ROLE' : '角色', width: 120, render: (row: RoleRow) => row.role },
    { key: 'cliRole', label: isEnglish ? 'CLI ROLE' : 'CLI 角色', width: 120, render: (row: RoleRow) => row.cliRole }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: () => openCreate('add'), disabled: offline || rows.length === 0 },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: () => openCreate('clone'), disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-adminroles-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：管理角色编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load admin roles: ' : '管理角色读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      {rows.some((row) => row.predefined) ? <div className="cwui-banner">{isEnglish ? 'Built-in admin roles are read-only. Clone a role to edit its permissions.' : '内置管理角色为只读。请克隆角色后编辑权限。'}</div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={visibleRows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={visibleRows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {createState ? (
        <CwDialog
          title={createState.mode === 'clone' ? (isEnglish ? 'Clone Admin Role' : '克隆管理角色') : (isEnglish ? 'Add Admin Role' : '添加管理角色')}
          isEnglish={isEnglish}
          onCancel={requestCloseCreate}
          onConfirm={() => void createRole()}
          confirmDisabled={creating}
          width={520}
          help={false}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-role-name" className="cwui-input" value={createState.name} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => setCreateState((current) => current ? { ...current, name: event.target.value } : current)} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Copy permissions from' : '复制权限来源'}>
              <select id="cw-role-template" className="cwui-select" value={createState.template} onChange={(event) => setCreateState((current) => current ? { ...current, template: event.target.value } : current)}>
                {templates.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </CwFormRow>
            <div className="cwui-form-note">{isEnglish ? 'This creates the role with the selected template permissions, then opens the full permission editor.' : '将按所选模板权限创建角色，随后打开完整权限编辑器。'}</div>
            {createError ? <div className="cwui-form-error">{createError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
      {detailName ? (
        <CwDialog
          title={isEnglish ? `Admin Role — ${detailName}` : `管理角色 — ${detailName}`}
          isEnglish={isEnglish}
          onCancel={() => setDetailName(null)}
          onConfirm={() => setDetailName(null)}
          width={980}
          footer={<button type="button" className="cwui-btn" onClick={() => setDetailName(null)}>{isEnglish ? 'Close' : '关闭'}</button>}
        >
          <div className="cwui-device-admin-embed">
            <ConfigSchemaPage
              initialSteps={[{ key: 'shared' }, { key: 'admin-role' }, { key: 'entry', name: detailName }]}
              rootLabel={isEnglish ? `Admin Role — ${detailName}` : `管理角色 — ${detailName}`}
              embedded
              onSaved={() => { reload(); }}
            />
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
