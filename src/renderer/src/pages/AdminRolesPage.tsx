import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Check,
  Copy,
  FileDown,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X
} from 'lucide-react'
import type { PathStep, SchemaNode, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  findElementAtPath,
  isMissingNodeError,
  localizedFieldLabel,
  parseConfigResponse,
  serializeElement,
  setElementTextAtPath
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import { usePagedList } from '../lib/use-paged-list'
import {
  Badge,
  Button,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Modal,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './AdminRolesPage.css'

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

type CreateState = { mode: 'add' | 'clone'; name: string; template: string }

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

function readRows(
  raw: string,
  steps: PathStep[],
  predefined: boolean,
  locale: string
): RoleRow[] {
  const node = parseConfigResponse(raw, steps)
  return (node?.children ?? [])
    .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
    .filter((entry) => !(predefined && entry.attributes.name === 'installeradmin'))
    .map((entry) => {
      const summary = roleSummary(entry)
      const name = entry.attributes.name ?? ''
      return {
        entry,
        key: `${predefined ? 'predefined' : 'shared'}:${name}`,
        name,
        description: textOf(entry, 'description'),
        role: summary.role,
        cliRole: summary.cliRole,
        predefined
      }
    })
    .sort((left, right) => left.name.localeCompare(right.name, locale, { numeric: true }))
}

async function fetchRaw(xpath: string): Promise<{ raw: string }> {
  try {
    return await unwrap(window.pa.executeRawApi({ action: 'get', xpath }))
  } catch (failure) {
    if (isMissingNodeError(failure)) return { raw: '' }
    throw failure
  }
}

function xpathName(name: string): string {
  return name.replace(/'/g, '&apos;')
}

function sharedEntryXPath(name: string): string {
  return `${SHARED_BASE}/entry[@name='${xpathName(name)}']`
}

export function AdminRolesPage(): JSX.Element {
  const { language, offline, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const locale = isEnglish ? 'en' : 'zh-CN'
  const [rows, setRows] = useState<RoleRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editRole, setEditRole] = useState<EditRoleState | null>(null)
  const [detailError, setDetailError] = useState('')
  const [permissionSchema, setPermissionSchema] = useState<SchemaNode | null>(null)
  const [schemaLoaded, setSchemaLoaded] = useState(false)
  const [permissionTab, setPermissionTab] = useState<RolePermissionTab>('webui')
  const [savingDetail, setSavingDetail] = useState(false)
  const [createState, setCreateState] = useState<CreateState | null>(null)
  const [createDirty, setCreateDirty] = useState(false)
  const [createError, setCreateError] = useState('')
  const [creating, setCreating] = useState(false)

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    void import('../assets/panos-schema.json')
      .then((module) => {
        if (cancelled) return
        const data = ((module as { default?: unknown }).default ?? module) as Record<string, unknown>
        const shared = data?.shared as Record<string, unknown> | undefined
        const roleNode = (
          (
            (shared?.['admin-role'] as Record<string, unknown> | undefined)?.entry as
              | Record<string, unknown>
              | undefined
          )?.role as Record<string, unknown> | undefined
        )
        const device = roleNode?.device as SchemaNode | undefined
        setPermissionSchema(device ?? null)
        setSchemaLoaded(true)
      })
      .catch(() => {
        if (cancelled) return
        setPermissionSchema(null)
        setSchemaLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const [predefinedResult, sharedResult] = await Promise.all([
          fetchRaw(PREDEFINED_BASE),
          fetchRaw(SHARED_BASE)
        ])
        if (cancelled) return
        const merged = [
          ...readRows(predefinedResult.raw, PREDEFINED_STEPS, true, locale),
          ...readRows(sharedResult.raw, SHARED_STEPS, false, locale)
        ]
        setRows(
          merged.sort(
            (left, right) =>
              Number(left.predefined) - Number(right.predefined) ||
              left.name.localeCompare(right.name, locale, { numeric: true })
          )
        )
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) {
          setRows([])
        } else {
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
  }, [locale, reloadKey])

  const canEdit = !offline && !error
  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter(
      (row) =>
        !needle ||
        [row.name, row.description, row.role].join(' ').toLowerCase().includes(needle)
    )
  }, [query, rows])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filteredRows, query)
  const templates = useMemo(() => [...new Set(rows.map((row) => row.name))], [rows])

  const openDetail = (row: RoleRow): void => {
    if (row.predefined) {
      notify(
        isEnglish
          ? 'Predefined admin roles are read-only here. Use Clone to create an editable copy.'
          : '预定义管理角色在此为只读。请使用“克隆”创建可编辑副本。',
        'info'
      )
      return
    }
    setEditRole({
      name: row.name,
      entry: cloneElement(row.entry),
      description: textOf(row.entry, 'description'),
      dirty: false
    })
    setPermissionTab('webui')
    setDetailError('')
  }

  const openCreate = (mode: 'add' | 'clone', sourceRow?: RoleRow): void => {
    const source = mode === 'clone' ? sourceRow : rows[0]
    if (!source) {
      notify(
        isEnglish
          ? 'No admin role is available to copy permissions from.'
          : '没有可用于复制权限的管理角色。',
        'error'
      )
      return
    }
    setCreateState({
      mode,
      name:
        mode === 'clone'
          ? uniqueCopyName(source.name, rows.map((row) => row.name), 31)
          : '',
      template: source.name
    })
    setCreateDirty(false)
    setCreateError('')
  }

  const updateCreate = (patch: Partial<CreateState>): void => {
    setCreateState((current) => (current ? { ...current, ...patch } : current))
    setCreateDirty(true)
    setCreateError('')
  }

  const closeCreate = (): void => {
    setCreateState(null)
    setCreateDirty(false)
    setCreateError('')
  }

  const requestCloseCreate = async (): Promise<void> => {
    if (creating) return
    if (createDirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'This new admin role will not be created.'
          : '当前新建的管理角色将不会创建。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    closeCreate()
  }

  const createRole = async (): Promise<void> => {
    if (!createState || creating || !canEdit) return
    const name = createState.name.trim()
    if (!name) {
      setCreateError(isEnglish ? 'Enter a name.' : '请输入名称。')
      return
    }
    if (!/^[A-Za-z0-9 ._-]{1,31}$/.test(name)) {
      setCreateError(
        isEnglish
          ? 'Name may contain up to 31 letters, digits, spaces, dots, underscores or hyphens.'
          : '名称最多 31 个字符，仅支持字母、数字、空格、点、下划线、短横线。'
      )
      return
    }
    if (rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setCreateError(isEnglish ? 'An admin role with this name already exists.' : '已存在同名管理角色。')
      return
    }
    const source = rows.find((row) => row.name === createState.template)
    if (!source) {
      setCreateError(isEnglish ? 'Select a template role.' : '请选择模板角色。')
      return
    }
    setCreating(true)
    setCreateError('')
    try {
      const entry = cloneElement(source.entry)
      entry.attributes.name = name
      await unwrap(
        window.pa.executeRawApi({
          action: 'set',
          xpath: SHARED_BASE,
          element: serializeElement(entry)
        })
      )
      notify(
        isEnglish
          ? `Admin role “${name}” created (not yet committed).`
          : `已创建管理角色“${name}”（尚未提交）。`,
        'success'
      )
      closeCreate()
      reload()
    } catch (creationError) {
      const message = messageOf(creationError)
      setCreateError(`${isEnglish ? 'Creation failed: ' : '创建失败：'}${message}`)
      notify(`${isEnglish ? 'Creation failed: ' : '创建失败：'}${message}`, 'error')
    } finally {
      setCreating(false)
    }
  }

  const requestCloseDetail = async (): Promise<void> => {
    if (savingDetail) return
    if (editRole?.dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? `Changes to admin role “${editRole.name}” will be lost on close.`
          : `管理角色“${editRole.name}”的修改尚未保存，关闭后会丢失。`,
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditRole(null)
    setDetailError('')
  }

  const updateRole = (mutator: (draft: XmlElement) => void): void => {
    setDetailError('')
    setEditRole((current) => {
      if (!current) return current
      const draft = cloneElement(current.entry)
      mutator(draft)
      return { ...current, entry: draft, dirty: true }
    })
  }

  const saveRole = async (): Promise<void> => {
    if (!editRole || savingDetail || !canEdit) return
    setSavingDetail(true)
    setDetailError('')
    try {
      const updated = cloneElement(editRole.entry)
      const description = editRole.description.trim()
      if (description) {
        setElementTextAtPath(updated, ['description'], description)
      } else {
        const index = updated.children.findIndex((child) => child.tag === 'description')
        if (index >= 0) updated.children.splice(index, 1)
      }
      await unwrap(
        window.pa.executeRawApi({
          action: 'edit',
          xpath: sharedEntryXPath(editRole.name),
          element: serializeElement(updated)
        })
      )
      notify(
        isEnglish
          ? `Admin role “${editRole.name}” saved (not yet committed).`
          : `已保存管理角色“${editRole.name}”（尚未提交）。`,
        'success'
      )
      setEditRole(null)
      reload()
    } catch (saveError) {
      const message = messageOf(saveError)
      setDetailError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${message}`)
      notify(`${isEnglish ? 'Save failed: ' : '保存失败：'}${message}`, 'error')
    } finally {
      setSavingDetail(false)
    }
  }

  const remove = async (row: RoleRow): Promise<void> => {
    if (!canEdit) return
    if (row.predefined) {
      notify(
        isEnglish
          ? 'Predefined admin roles cannot be deleted here. Clone one to create an editable role.'
          : '预定义管理角色不能在此删除，请克隆后创建可编辑角色。',
        'error'
      )
      return
    }
    const ok = await confirm({
      title: isEnglish ? 'Delete Admin Role' : '删除管理角色',
      message: isEnglish
        ? `Delete admin role “${row.name}”?`
        : `确定删除管理角色“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({ action: 'delete', xpath: sharedEntryXPath(row.name) })
      )
      notify(
        isEnglish
          ? `Admin role “${row.name}” deleted (not yet committed).`
          : `已删除管理角色“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Description', 'Role', 'CLI Role']
    const lines = filteredRows.map((row) =>
      [row.name, row.description, row.role, row.cliRole]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'admin-roles.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const permissionIcon = (value: string): JSX.Element => {
    if (value === 'enable') return <Check size={14} />
    if (value === 'read-only') return <Minus size={14} />
    if (value === 'disable') return <X size={14} />
    return <Minus size={14} />
  }

  const enumValueLabel = (value: string): string => {
    if (value === 'deviceadmin') return isEnglish ? 'Device Admin' : '设备管理员'
    if (value === 'devicereader') return isEnglish ? 'Device Reader' : '设备只读'
    if (value === 'superuser') return 'Superuser'
    if (value === 'superreader') return 'Superreader'
    return value
  }

  const canModifyRole = !offline && !savingDetail

  const renderPermissionNode = (
    node: SchemaNode,
    key: string,
    path: string[],
    depth: number
  ): JSX.Element | null => {
    const attr = (node['@attr'] ?? {}) as Record<string, unknown>
    if (attr.hidden === 'yes' || attr.internal === 'yes') return null
    const nodeType = attr['node-type']
    const label = localizedFieldLabel(node, key)
    if (nodeType === 'sequence' || nodeType === 'choice') {
      const children = Object.entries(node)
        .filter(([childKey]) => !childKey.startsWith('@'))
        .map(([childKey, value]) =>
          value && typeof value === 'object'
            ? renderPermissionNode(value as SchemaNode, childKey, [...path, childKey], depth + 1)
            : null
        )
        .filter((child): child is JSX.Element => child !== null)
      if (children.length === 0) return null
      return (
        <div
          className={`admin-role-perm-group admin-role-perm-depth-${Math.min(depth, 4)}`}
          key={path.join('/')}
        >
          <div className="admin-role-perm-group-title">{label}</div>
          <div className="admin-role-perm-children">{children}</div>
        </div>
      )
    }
    if (nodeType !== 'element' && nodeType !== 'enum' && nodeType !== 'bool') return null
    const enumValues = Array.isArray(attr.enum)
      ? (attr.enum as Array<Record<string, unknown>>)
          .map((item) => String(item?.value ?? ''))
          .filter(Boolean)
      : nodeType === 'bool'
        ? ['yes', 'no']
        : []
    const current =
      (editRole
        ? findElementAtPath(editRole.entry, ['role', 'device', permissionTab, ...path])?.text?.trim()
        : '') ||
      (typeof attr.default === 'string' ? attr.default : '') ||
      enumValues[0] ||
      ''
    const setValue = (value: string): void =>
      updateRole((draft) => setElementTextAtPath(draft, ['role', 'device', permissionTab, ...path], value))
    const triState =
      enumValues.length > 0 &&
      enumValues.every((value) => ['enable', 'disable', 'read-only'].includes(value))
    if (triState) {
      const next = enumValues[(enumValues.indexOf(current) + 1) % enumValues.length] ?? enumValues[0]
      return (
        <div
          className="admin-role-perm-leaf"
          key={path.join('/')}
          title={`${label}: ${current}`}
        >
          <IconButton
            label={`${label}: ${current}`}
            className={`admin-role-perm-toggle is-${current}`}
            onClick={() => setValue(next)}
            disabled={!canModifyRole}
          >
            {permissionIcon(current)}
          </IconButton>
          <span>{label}</span>
        </div>
      )
    }
    const options =
      current && !enumValues.includes(current) ? [current, ...enumValues] : enumValues
    return (
      <Field key={path.join('/')} label={label} className="admin-role-perm-field">
        {enumValues.length > 0 ? (
          <SelectInput
            value={current}
            disabled={!canModifyRole}
            onChange={(event) => setValue(event.target.value)}
          >
            {options.map((option) => (
              <option key={option} value={option}>
                {enumValueLabel(option)}
              </option>
            ))}
          </SelectInput>
        ) : (
          <TextInput
            value={current}
            spellCheck={false}
            disabled={!canModifyRole}
            onChange={(event) => setValue(event.target.value)}
          />
        )}
      </Field>
    )
  }

  const renderPermissionTab = (): JSX.Element => {
    if (!schemaLoaded) {
      return (
        <div className="admin-role-perm-note">
          {isEnglish ? 'Loading permission schema…' : '正在加载权限 schema…'}
        </div>
      )
    }
    if (!permissionSchema) {
      return (
        <div className="admin-role-perm-note">
          {isEnglish
            ? 'The permission schema is unavailable; permissions cannot be edited.'
            : '权限 schema 不可用，无法编辑权限。'}
        </div>
      )
    }
    const tabSchema = permissionSchema[permissionTab]
    if (!tabSchema || typeof tabSchema !== 'object') {
      return (
        <div className="admin-role-perm-note">
          {isEnglish
            ? 'Permissions are not available for this tab.'
            : '当前页签没有可用的权限定义。'}
        </div>
      )
    }
    const tabNode = tabSchema as SchemaNode
    const tabType = ((tabNode['@attr'] ?? {}) as Record<string, unknown>)['node-type']
    if (tabType === 'element' || tabType === 'enum' || tabType === 'bool') {
      const leaf = renderPermissionNode(tabNode, permissionTab, [], 1)
      return leaf ? (
        <div className="admin-role-perm-tree">{leaf}</div>
      ) : (
        <div className="admin-role-perm-note">
          {isEnglish ? 'No permissions in this tab.' : '此页签没有权限项。'}
        </div>
      )
    }
    const children = Object.entries(tabSchema as SchemaNode)
      .filter(([childKey]) => !childKey.startsWith('@'))
      .map(([childKey, value]) =>
        value && typeof value === 'object'
          ? renderPermissionNode(value as SchemaNode, childKey, [childKey], 1)
          : null
      )
      .filter((child): child is JSX.Element => child !== null)
    return children.length > 0 ? (
      <div className="admin-role-perm-tree">{children}</div>
    ) : (
      <div className="admin-role-perm-note">
        {isEnglish ? 'No permissions in this tab.' : '此页签没有权限项。'}
      </div>
    )
  }

  const submitCreate = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void createRole()
  }

  const loadingState = loading && rows.length === 0 && !error

  return (
    <div className="page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Admin Roles' : '设备 > 管理角色'}
        title={isEnglish ? 'Admin Roles' : '管理角色'}
        description={
          isEnglish
            ? 'Role-based administrator permissions for Web UI, XML API, CLI and REST API.'
            : '基于角色的管理员权限，覆盖 Web UI、XML API、命令行与 REST API。'
        }
        actions={
          <>
            <Button
              variant="secondary"
              icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
              onClick={reload}
              disabled={loading}
            >
              {isEnglish ? 'Refresh' : '刷新'}
            </Button>
            <Button variant="secondary" icon={<FileDown size={15} />} onClick={exportCsv}>
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={() => openCreate('add')}
              disabled={!canEdit || loading || rows.length === 0}
            >
              {isEnglish ? 'Add Admin Role' : '新建管理角色'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：管理角色编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load admin roles: ' : '管理角色读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}
      {rows.some((row) => row.predefined) ? (
        <Notice tone="info">
          {isEnglish
            ? 'Built-in admin roles are read-only. Clone a role to edit its permissions.'
            : '内置管理角色为只读。请克隆角色后编辑权限。'}
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish ? 'Search name, description or role...' : '搜索名称、描述或角色...'
            }
          />
          <div className="toolbar-meta" style={{ gap: 10 }}>
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${total} matched` : `筛选出 ${total} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${filteredRows.length} total` : `共 ${filteredRows.length} 条`}</span>
            )}
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : filteredRows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <ShieldCheck size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching admin roles'
                  : '没有匹配的管理角色'
                : isEnglish
                  ? 'No admin roles yet'
                  : '还没有管理角色'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a role from a template. Built-in roles can be cloned to create an editable copy.'
                  : '基于模板创建角色。可克隆内置角色以创建可编辑副本。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>{isEnglish ? 'Clear search' : '清除搜索'}</Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={() => openCreate('add')}
                  disabled={!canEdit || rows.length === 0}
                >
                  {isEnglish ? 'Add Admin Role' : '新建管理角色'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: '24%' }}>{isEnglish ? 'Name' : '名称'}</th>
                    <th style={{ width: '38%' }}>{isEnglish ? 'Description' : '描述'}</th>
                    <th style={{ width: '12%' }}>{isEnglish ? 'Role' : '角色'}</th>
                    <th style={{ width: '12%' }}>{isEnglish ? 'CLI Role' : 'CLI 角色'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                          <button
                            type="button"
                            className="link-cell"
                            title={row.name}
                            onClick={() => openDetail(row)}
                          >
                            {row.name}
                          </button>
                          {row.predefined ? (
                            <Badge tone="neutral">{isEnglish ? 'Built-in' : '内置'}</Badge>
                          ) : null}
                        </div>
                      </td>
                      <td>
                        <span className="cell-description" title={row.description}>
                          {row.description || '—'}
                        </span>
                      </td>
                      <td>{row.role}</td>
                      <td>{row.cliRole}</td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={
                              row.predefined
                                ? isEnglish
                                  ? 'Predefined admin roles are read-only; clone to edit'
                                  : '预定义管理角色为只读，请克隆后编辑'
                                : isEnglish
                                  ? `Edit ${row.name}`
                                  : `编辑 ${row.name}`
                            }
                            onClick={() => openDetail(row)}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Clone ${row.name}` : `克隆 ${row.name}`}
                            onClick={() => openCreate('clone', row)}
                            disabled={!canEdit}
                          >
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label={
                              row.predefined
                                ? isEnglish
                                  ? 'Predefined admin roles cannot be deleted here'
                                  : '预定义管理角色不能在此删除'
                                : isEnglish
                                  ? `Delete ${row.name}`
                                  : `删除 ${row.name}`
                            }
                            tone="danger"
                            onClick={() => void remove(row)}
                            disabled={!canEdit}
                          >
                            <Trash2 size={16} />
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

      <Modal
        open={createState !== null}
        title={
          createState
            ? createState.mode === 'clone'
              ? isEnglish
                ? 'Clone Admin Role'
                : '克隆管理角色'
              : isEnglish
                ? 'Add Admin Role'
                : '添加管理角色'
            : ''
        }
        width={520}
        onClose={() => void requestCloseCreate()}
        footer={
          <>
            <Button onClick={() => void requestCloseCreate()} disabled={creating}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="admin-role-create-form"
              loading={creating}
              disabled={!createState || creating || !canEdit}
            >
              {isEnglish ? 'Create' : '创建'}
            </Button>
          </>
        }
      >
        {createState ? (
          <form id="admin-role-create-form" className="form-stack" onSubmit={submitCreate}>
            {createError ? <Notice tone="danger">{createError}</Notice> : null}
            <Field
              label={isEnglish ? 'Name' : '名称'}
              required
              hint={
                isEnglish
                  ? 'Up to 31 letters, digits, spaces, dots, underscores or hyphens.'
                  : '最多 31 个字符，仅支持字母、数字、空格、点、下划线、短横线。'
              }
            >
              <TextInput
                value={createState.name}
                maxLength={31}
                spellCheck={false}
                autoComplete="off"
                autoFocus
                disabled={creating}
                onChange={(event) => updateCreate({ name: event.target.value })}
              />
            </Field>
            <Field label={isEnglish ? 'Copy permissions from' : '复制权限来源'}>
              <SelectInput
                value={createState.template}
                disabled={creating || templates.length === 0}
                onChange={(event) => updateCreate({ template: event.target.value })}
              >
                {templates.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <p className="modal-description">
              {isEnglish
                ? 'This creates the role with the selected template permissions. After creation, click the role name to edit its permissions.'
                : '将按所选模板权限创建角色。创建后可点击角色名称编辑权限。'}
            </p>
          </form>
        ) : null}
      </Modal>

      <Drawer
        open={editRole !== null}
        title={isEnglish ? 'Admin Role Profile' : '管理角色配置'}
        description={
          isEnglish
            ? 'Permissions are stored in the same role/device XML branches; unshown fields are preserved on save. Changes are written to candidate configuration only.'
            : '权限写入原有 role/device XML 分支，未显示的字段保存时会保留；仅写入候选配置。'
        }
        width={980}
        onClose={() => void requestCloseDetail()}
        footer={
          editRole ? (
            <>
              <Button variant="secondary" onClick={() => void requestCloseDetail()} disabled={savingDetail}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                loading={savingDetail}
                onClick={() => void saveRole()}
                disabled={savingDetail || !editRole.dirty || !canEdit}
              >
                {isEnglish ? 'Save' : '保存'}
              </Button>
            </>
          ) : undefined
        }
      >
        {editRole ? (
          <div className="form-stack">
            {detailError ? <Notice tone="danger">{detailError}</Notice> : null}
            <div className="form-grid-2">
              <Field label={isEnglish ? 'Name' : '名称'}>
                <TextInput value={editRole.name} disabled spellCheck={false} />
              </Field>
              <Field label={isEnglish ? 'Description' : '描述'}>
                <TextInput
                  value={editRole.description}
                  maxLength={255}
                  spellCheck={false}
                  disabled={!canModifyRole}
                  onChange={(event) => {
                    const description = event.target.value
                    setDetailError('')
                    setEditRole((current) =>
                      current ? { ...current, description, dirty: true } : current
                    )
                  }}
                />
              </Field>
            </div>
            <div
              className="admin-role-tabs"
              role="tablist"
              aria-label={isEnglish ? 'Permission area' : '权限区域'}
            >
              {ROLE_PERMISSION_TABS.map((tab) => (
                <Button
                  key={tab.key}
                  role="tab"
                  aria-selected={permissionTab === tab.key}
                  variant={permissionTab === tab.key ? 'primary' : 'ghost'}
                  size="sm"
                  onClick={() => setPermissionTab(tab.key)}
                >
                  {isEnglish ? tab.en : tab.zh}
                </Button>
              ))}
            </div>
            {renderPermissionTab()}
            {permissionTab !== 'cli' ? (
              <div className="admin-role-perm-legend">
                <span>
                  <i className="is-enable">
                    <Check size={13} />
                  </i>
                  {isEnglish ? 'Enable' : '启用'}
                </span>
                <span>
                  <i className="is-read-only">
                    <Minus size={13} />
                  </i>
                  {isEnglish ? 'Read Only' : '只读'}
                </span>
                <span>
                  <i className="is-disable">
                    <X size={13} />
                  </i>
                  {isEnglish ? 'Disable' : '禁用'}
                </span>
              </div>
            ) : null}
            <Notice tone="info">
              {isEnglish
                ? 'To create an editable copy of a built-in role, close this panel and use Clone. Unknown XML fields and attributes are kept when saving.'
                : '如需创建内置角色的可编辑副本，请关闭此面板后使用“克隆”。保存时会保留未知 XML 字段与属性。'}
            </Notice>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
