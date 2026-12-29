import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, CircleMinus, CirclePlus, Copy, FileDown, Minus, X } from 'lucide-react'
import type { PathStep, SchemaNode, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement, findElementAtPath, isMissingNodeError, localizedFieldLabel, parseConfigResponse, setElementTextAtPath, serializeElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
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
type EditRoleState = { name: string; entry: XmlElement; description: string; dirty: boolean }
type RolePermissionTab = 'webui' | 'xmlapi' | 'cli' | 'restapi'
const ROLE_PERMISSION_TABS: Array<{ key: RolePermissionTab; en: string; zh: string }> = [
  { key: 'webui', en: 'Web UI', zh: 'Web UI' },
  { key: 'xmlapi', en: 'XML API', zh: 'XML API' },
  { key: 'cli', en: 'Command Line', zh: '命令行' },
  { key: 'restapi', en: 'REST API', zh: 'REST API' }
]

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
  const [editRole, setEditRole] = useState<EditRoleState | null>(null)
  const [permissionSchema, setPermissionSchema] = useState<SchemaNode | null>(null)
  const [permissionTab, setPermissionTab] = useState<RolePermissionTab>('webui')
  const [savingDetail, setSavingDetail] = useState(false)
  const [createState, setCreateState] = useState<CreateState>(null)
  const [createError, setCreateError] = useState('')
  const [creating, setCreating] = useState(false)

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])
  useEffect(() => {
    let cancelled = false
    void import('../assets/panos-schema.json').then((module) => {
      if (cancelled) return
      const data = ((module as { default?: unknown }).default ?? module) as Record<string, unknown>
      const shared = data?.shared as Record<string, unknown> | undefined
      const roleNode = (((shared?.['admin-role'] as Record<string, unknown> | undefined)?.entry as Record<string, unknown> | undefined)?.role as Record<string, unknown> | undefined)
      const device = roleNode?.device as SchemaNode | undefined
      setPermissionSchema(device ?? null)
    }).catch(() => { if (!cancelled) setPermissionSchema(null) })
    return () => { cancelled = true }
  }, [])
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
    setEditRole({ name: row.name, entry: cloneElement(row.entry), description: textOf(row.entry, 'description'), dirty: false })
    setPermissionTab('webui')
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
  const closeDetail = (): void => { if (savingDetail) return; setEditRole(null) }
  const updateRole = (mutator: (draft: XmlElement) => void): void => {
    setEditRole((current) => {
      if (!current) return current
      const draft = cloneElement(current.entry)
      mutator(draft)
      return { ...current, entry: draft, dirty: true }
    })
  }
  const saveRole = async (): Promise<void> => {
    if (!editRole || savingDetail || offline) return
    setSavingDetail(true)
    try {
      const updated = cloneElement(editRole.entry)
      if (editRole.description.trim()) setElementTextAtPath(updated, ['description'], editRole.description.trim())
      else { const index = updated.children.findIndex((child) => child.tag === 'description'); if (index >= 0) updated.children.splice(index, 1) }
      await unwrap(window.pa.executeRawApi({ action: 'edit', xpath: `${SHARED_BASE}/entry[@name='${editRole.name.replace(/'/g, '&apos;')}']`, element: serializeElement(updated) }))
      notify(isEnglish ? `Admin role “${editRole.name}” saved (not yet committed).` : `已保存管理角色“${editRole.name}”（尚未提交）。`, 'success')
      setEditRole(null)
      reload()
    } catch (saveError) {
      notify(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`, 'error')
    } finally {
      setSavingDetail(false)
    }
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

  const permissionIcon = (value: string): JSX.Element => {
    if (value === 'enable') return <Check size={14} />
    if (value === 'read-only') return <Minus size={14} />
    if (value === 'disable') return <X size={14} />
    return <Minus size={14} />
  }
  const renderPermissionNode = (node: SchemaNode, key: string, path: string[], depth: number): JSX.Element | null => {
    const attr = (node['@attr'] ?? {}) as Record<string, unknown>
    if (attr.hidden === 'yes' || attr.internal === 'yes') return null
    const nodeType = attr['node-type']
    const label = localizedFieldLabel(node, key)
    if (nodeType === 'sequence' || nodeType === 'choice') {
      const children = Object.entries(node)
        .filter(([childKey]) => !childKey.startsWith('@'))
        .map(([childKey, value]) => (value && typeof value === 'object') ? renderPermissionNode(value as SchemaNode, childKey, [...path, childKey], depth + 1) : null)
        .filter((child): child is JSX.Element => child !== null)
      if (children.length === 0) return null
      return (
        <div className={`cwui-role-perm-group cwui-role-perm-depth-${Math.min(depth, 4)}`} key={path.join('/')}>
          <div className="cwui-role-perm-group-title">{label}</div>
          <div className="cwui-role-perm-children">{children}</div>
        </div>
      )
    }
    if (nodeType !== 'element' && nodeType !== 'enum' && nodeType !== 'bool') return null
    const enumValues = Array.isArray(attr.enum)
      ? (attr.enum as Array<Record<string, unknown>>).map((item) => String(item?.value ?? '')).filter(Boolean)
      : nodeType === 'bool' ? ['yes', 'no'] : []
    const current = (editRole ? findElementAtPath(editRole.entry, ['role', 'device', permissionTab, ...path])?.text?.trim() : '') || (typeof attr.default === 'string' ? attr.default : '') || enumValues[0] || ''
    const setValue = (value: string): void => updateRole((draft) => setElementTextAtPath(draft, ['role', 'device', permissionTab, ...path], value))
    const triState = enumValues.length > 0 && enumValues.every((value) => ['enable', 'disable', 'read-only'].includes(value))
    if (triState) {
      const next = enumValues[(enumValues.indexOf(current) + 1) % enumValues.length] ?? enumValues[0]
      return (
        <div className="cwui-role-perm-leaf" key={path.join('/')} title={`${label}: ${current}`}>
          <button type="button" className={`cwui-role-perm-toggle is-${current}`} aria-label={`${label}: ${current}`} onClick={() => setValue(next)}>{permissionIcon(current)}</button>
          <span>{label}</span>
        </div>
      )
    }
    return (
      <CwFormRow key={path.join('/')} label={label}>
        {enumValues.length > 0 ? (
          <select className="cwui-select" value={current} onChange={(event) => setValue(event.target.value)}>
            {enumValues.map((option) => <option key={option} value={option}>{option === 'deviceadmin' ? (isEnglish ? 'Device Admin' : '设备管理员') : option === 'devicereader' ? (isEnglish ? 'Device Reader' : '设备只读') : option === 'superuser' ? 'Superuser' : option === 'superreader' ? 'Superreader' : option}</option>)}
          </select>
        ) : (
          <input className="cwui-input" value={current} spellCheck={false} onChange={(event) => setValue(event.target.value)} />
        )}
      </CwFormRow>
    )
  }
  const renderPermissionTab = (): JSX.Element => {
    if (!permissionSchema) return <div className="cwui-form-note">{isEnglish ? 'Loading permission schema…' : '正在加载权限 schema…'}</div>
    const tabSchema = permissionSchema[permissionTab]
    if (!tabSchema || typeof tabSchema !== 'object') return <div className="cwui-form-note">{isEnglish ? 'Permissions are not available for this tab.' : '当前页签没有可用的权限定义。'}</div>
    const tabNode = tabSchema as SchemaNode
    const tabType = ((tabNode['@attr'] ?? {}) as Record<string, unknown>)['node-type']
    if (tabType === 'element' || tabType === 'enum' || tabType === 'bool') {
      const leaf = renderPermissionNode(tabNode, permissionTab, [], 1)
      return leaf ? <div className="cwui-role-perm-tree">{leaf}</div> : <div className="cwui-form-note">{isEnglish ? 'No permissions in this tab.' : '此页签没有权限项。'}</div>
    }
    const children = Object.entries(tabSchema as SchemaNode)
      .filter(([childKey]) => !childKey.startsWith('@'))
      .map(([childKey, value]) => (value && typeof value === 'object') ? renderPermissionNode(value as SchemaNode, childKey, [childKey], 1) : null)
      .filter((child): child is JSX.Element => child !== null)
    return children.length > 0 ? <div className="cwui-role-perm-tree">{children}</div> : <div className="cwui-form-note">{isEnglish ? 'No permissions in this tab.' : '此页签没有权限项。'}</div>
  }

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
            <div className="cwui-form-note">{isEnglish ? 'This creates the role with the selected template permissions. After creation, click the role name to edit its permissions.' : '将按所选模板权限创建角色。创建后可点击角色名称编辑权限。'}</div>
            {createError ? <div className="cwui-form-error">{createError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
      {editRole ? (
        <CwDialog
          title={isEnglish ? 'Admin Role Profile' : '管理角色配置'}
          isEnglish={isEnglish}
          onCancel={closeDetail}
          onConfirm={() => void saveRole()}
          confirmDisabled={savingDetail || !editRole.dirty}
          confirmLabel={isEnglish ? 'OK' : '确定'}
          cancelLabel={isEnglish ? 'Cancel' : '取消'}
          width={980}
          help
        >
          <div className="cwui-form cwui-role-editor">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input className="cwui-input" value={editRole.name} disabled />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Description' : '描述'}>
              <input id="cw-role-description" className="cwui-input" value={editRole.description} maxLength={255} spellCheck={false} onChange={(event) => setEditRole((current) => current ? { ...current, description: event.target.value, dirty: true } : current)} />
            </CwFormRow>
            <div className="cwui-dialog-tabs" role="tablist">
              {ROLE_PERMISSION_TABS.map((tab) => (
                <button key={tab.key} type="button" role="tab" aria-selected={permissionTab === tab.key} className={`cwui-dialog-tab ${permissionTab === tab.key ? 'is-active' : ''}`} onClick={() => setPermissionTab(tab.key)}>{isEnglish ? tab.en : tab.zh}</button>
              ))}
            </div>
            {renderPermissionTab()}
            {permissionTab !== 'cli' ? <div className="cwui-role-perm-legend"><span><i className="is-enable"><Check size={13} /></i>{isEnglish ? 'Enable' : '启用'}</span><span><i className="is-read-only"><Minus size={13} /></i>{isEnglish ? 'Read Only' : '只读'}</span><span><i className="is-disable"><X size={13} /></i>{isEnglish ? 'Disable' : '禁用'}</span></div> : null}
            <div className="cwui-form-note">{isEnglish ? 'Permissions are stored in the same role/device XML branches; unshown fields are preserved on save. Changes are written to candidate configuration only.' : '权限写入原有 role/device XML 分支，未显示的字段保存时会保留；仅写入候选配置。'}</div>
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
