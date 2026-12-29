import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileDown, Pencil, Plus, RefreshCw, Search, Trash2, UserCog } from 'lucide-react'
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
  Textarea,
  TextInput
} from '../components/ui'
import { generatePanosPhash } from './LocalUsersPage'

const BASE = '/config/mgt-config/users'
const STEPS: PathStep[] = [{ key: 'mgt-config' }, { key: 'users' }]
const AUTH_STEPS: PathStep[] = [{ key: 'shared' }, { key: 'authentication-profile' }]
const PASSWORD_STEPS: PathStep[] = [{ key: 'mgt-config' }, { key: 'password-profile' }]
const ROLE_PREDEFINED_STEPS: PathStep[] = [{ key: 'predefined' }, { key: 'admin-role' }]
const ROLE_SHARED_STEPS: PathStep[] = [{ key: 'shared' }, { key: 'admin-role' }]

type AdminRow = {
  entry: XmlElement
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
  return (childOf(parent, tag)?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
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

function parseNames(raw: string, steps: PathStep[], locale: string): string[] {
  const node = parseConfigResponse(raw, steps)
  return [
    ...new Set(
      (node?.children ?? [])
        .filter((child) => child.tag === 'entry' && child.attributes.name)
        .map((child) => child.attributes.name ?? '')
    )
  ].sort((left, right) => left.localeCompare(right, locale, { numeric: true }))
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

function entryXPath(name: string): string {
  return `${BASE}/entry[@name='${xpathName(name)}']`
}

const KNOWN_ROLE_BRANCHES = ['superuser', 'superreader', 'deviceadmin', 'devicereader', 'custom']

/**
 * Replace the role-based known branches while keeping any unknown siblings and
 * attributes inside `<permissions>` / `<role-based>`.
 */
function applyRole(entry: XmlElement, roleToken: string): void {
  let permissions = childOf(entry, 'permissions')
  if (!permissions) {
    permissions = emptyElement('permissions')
    entry.children.push(permissions)
  }
  let roleBased = childOf(permissions, 'role-based')
  if (!roleBased) {
    roleBased = emptyElement('role-based')
    permissions.children.push(roleBased)
  }
  roleBased.children = roleBased.children.filter((child) => !KNOWN_ROLE_BRANCHES.includes(child.tag))
  if (roleToken === 'superuser' || roleToken === 'superreader') {
    const node = emptyElement(roleToken)
    node.text = 'yes'
    roleBased.children.push(node)
    return
  }
  if (roleToken.startsWith('deviceadmin:') || roleToken.startsWith('devicereader:')) {
    const [kind, profile] = roleToken.split(':', 2)
    const node = emptyElement(kind)
    const member = emptyElement('member')
    member.text = profile
    node.children.push(member)
    roleBased.children.push(node)
    return
  }
  if (roleToken.startsWith('custom:')) {
    const custom = emptyElement('custom')
    const profile = emptyElement('profile')
    profile.text = roleToken.slice('custom:'.length)
    custom.children.push(profile)
    roleBased.children.push(custom)
  }
}

export function AdministratorsPage(): JSX.Element {
  const { session, language, offline, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const locale = isEnglish ? 'en' : 'zh-CN'
  const [rows, setRows] = useState<AdminRow[]>([])
  const [authProfiles, setAuthProfiles] = useState<string[]>([])
  const [passwordProfiles, setPasswordProfiles] = useState<string[]>([])
  const [roleProfiles, setRoleProfiles] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<AdminEditor | null>(null)
  const [editorDirty, setEditorDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const [usersResult, authResult, passwordResult, predefResult, sharedResult] = await Promise.all([
          fetchRaw(BASE),
          fetchRaw('/config/shared/authentication-profile'),
          fetchRaw('/config/mgt-config/password-profile'),
          fetchRaw('/config/predefined/admin-role'),
          fetchRaw('/config/shared/admin-role')
        ])
        if (cancelled) return
        const node = parseConfigResponse(usersResult.raw, STEPS)
        const parsed = (node?.children ?? [])
          .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((entry) => {
            const role = parseRole(entry)
            return {
              entry,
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
        setRows(parsed.sort((left, right) => left.name.localeCompare(right.name, locale, { numeric: true })))
        setAuthProfiles(parseNames(authResult.raw, AUTH_STEPS, locale))
        setPasswordProfiles(parseNames(passwordResult.raw, PASSWORD_STEPS, locale))
        setRoleProfiles(
          [
            ...new Set([
              ...parseNames(predefResult.raw, ROLE_PREDEFINED_STEPS, locale),
              ...parseNames(sharedResult.raw, ROLE_SHARED_STEPS, locale)
            ])
          ].filter((name) => name !== 'installeradmin')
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
        [row.name, row.description, row.authenticationProfile, row.roleLabel]
          .join(' ')
          .toLowerCase()
          .includes(needle)
    )
  }, [query, rows])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filteredRows, query)

  const roleOptions = useMemo(
    () => [
      { value: 'superuser', label: isEnglish ? 'Superuser' : '超级用户' },
      { value: 'superreader', label: isEnglish ? 'Super Reader' : '超级只读用户' },
      ...roleProfiles.map((name) => ({ value: `deviceadmin:${name}`, label: name }))
    ],
    [isEnglish, roleProfiles]
  )

  const openCreate = (): void => {
    if (!canEdit) return
    setEditor({
      isNew: true,
      originalName: '',
      entry: null,
      name: '',
      description: '',
      authenticationProfile: '',
      passwordProfile: '',
      clientCertOnly: false,
      publicKey: '',
      usePublicKey: false,
      roleToken: 'superuser',
      roleLabel: 'Superuser',
      password: '',
      confirm: ''
    })
    setEditorDirty(false)
    setFormError('')
  }

  const openEdit = (row: AdminRow): void => {
    if (!canEdit) return
    setEditor({
      isNew: false,
      originalName: row.name,
      entry: cloneElement(row.entry),
      name: row.name,
      description: row.description,
      authenticationProfile: row.authenticationProfile,
      passwordProfile: row.passwordProfile,
      clientCertOnly: row.clientCertOnly,
      publicKey: row.publicKey,
      usePublicKey: Boolean(row.publicKey),
      roleToken: row.roleToken,
      roleLabel: row.roleLabel,
      password: '',
      confirm: ''
    })
    setEditorDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<AdminEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setEditorDirty(true)
    setFormError('')
  }

  const closeEditor = (): void => {
    setEditor(null)
    setEditorDirty(false)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (editorDirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this administrator will be lost on close.'
          : '当前管理员的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    closeEditor()
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || !canEdit) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter an administrator name.' : '请输入管理员名称。')
      return
    }
    if (!/^[A-Za-z0-9._@-]{1,63}$/.test(name)) {
      setFormError(
        isEnglish
          ? 'Name may contain up to 63 letters, digits, dots, underscores, @ or hyphens.'
          : '名称最多 63 个字符，仅支持字母、数字、点、下划线、@ 和短横线。'
      )
      return
    }
    if (editor.isNew && rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'An administrator with this name already exists.' : '已存在同名管理员。')
      return
    }
    if (editor.password !== editor.confirm) {
      setFormError(isEnglish ? 'The passwords do not match.' : '两次输入的密码不一致。')
      return
    }
    if (editor.isNew && !editor.password) {
      setFormError(isEnglish ? 'Enter a password.' : '请输入密码。')
      return
    }
    if (editor.usePublicKey && !editor.publicKey.trim()) {
      setFormError(isEnglish ? 'Enter the public key.' : '请输入公钥。')
      return
    }
    if (editor.isNew && !editor.roleToken) {
      setFormError(isEnglish ? 'Select an administrator role.' : '请选择管理员角色。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = editor.isNew
        ? emptyElement('entry', { name })
        : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
      entry.attributes.name = name
      const setText = (tag: string, value: string): void => {
        entry.children = entry.children.filter((child) => child.tag !== tag)
        if (value.trim()) {
          const node = emptyElement(tag)
          node.text = value.trim()
          entry.children.push(node)
        }
      }
      setText('description', editor.description)
      setText('authentication-profile', editor.authenticationProfile)
      setText('password-profile', editor.passwordProfile)
      entry.children = entry.children.filter((child) => child.tag !== 'client-certificate-only')
      if (editor.clientCertOnly) {
        const node = emptyElement('client-certificate-only')
        node.text = 'yes'
        entry.children.push(node)
      }
      setText('public-key', editor.usePublicKey ? editor.publicKey : '')
      if (editor.password) {
        const phash = await generatePanosPhash(name, editor.password)
        setText('phash', phash)
      } else if (editor.isNew) {
        throw new Error(
          isEnglish ? 'A password is required for a new administrator.' : '新管理员必须设置密码。'
        )
      }
      const currentRoleToken =
        rows.find((row) => row.name === editor.originalName)?.roleToken ?? 'keep'
      if (editor.roleToken && (editor.isNew || editor.roleToken !== currentRoleToken)) {
        applyRole(entry, editor.roleToken)
      }
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: BASE, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: entryXPath(editor.originalName),
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `Administrator “${name}” created (not yet committed).`
            : `已创建管理员“${name}”（尚未提交）。`
          : isEnglish
            ? `Administrator “${name}” saved (not yet committed).`
            : `已保存管理员“${name}”（尚未提交）。`,
        'success'
      )
      closeEditor()
      reload()
    } catch (saveError) {
      const message = messageOf(saveError)
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${message}`)
      notify(`${isEnglish ? 'Save failed: ' : '保存失败：'}${message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (row: AdminRow): Promise<void> => {
    if (!canEdit) return
    if (row.name === session.username) {
      notify(
        isEnglish
          ? 'The currently signed-in administrator cannot be deleted here.'
          : '不能在此删除当前登录的管理员。',
        'error'
      )
      return
    }
    const ok = await confirm({
      title: isEnglish ? 'Delete Administrator' : '删除管理员',
      message: isEnglish
        ? `Delete administrator “${row.name}”?`
        : `确定删除管理员“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(row.name) }))
      notify(
        isEnglish
          ? `Administrator “${row.name}” deleted (not yet committed).`
          : `已删除管理员“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = [
      'Name',
      'Role',
      'Authentication Profile',
      'Description',
      'Password Profile',
      'Client Certificate Authentication (Web)',
      'Public Key Authentication (SSH)',
      'Profile',
      'Locked User'
    ]
    const lines = filteredRows.map((row) =>
      [
        row.name,
        row.roleLabel,
        row.authenticationProfile,
        row.description,
        row.passwordProfile,
        row.clientCertOnly ? 'Yes' : 'No',
        row.publicKey ? 'Yes' : 'No',
        '',
        ''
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
    anchor.download = 'administrators.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const includeCurrent = (options: string[], current: string): string[] =>
    current && !options.includes(current) ? [current, ...options] : options

  const submitEditor = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const loadingState = loading && rows.length === 0 && !error

  return (
    <div className="page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Administrators' : '设备 > 管理员'}
        title={isEnglish ? 'Administrators' : '管理员'}
        description={
          isEnglish
            ? 'Local administrators with roles, authentication profiles, password profiles and SSH public keys.'
            : '本地管理员，包含角色、身份验证配置文件、密码配置文件与 SSH 公钥。'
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
              onClick={openCreate}
              disabled={!canEdit || loading}
            >
              {isEnglish ? 'Add Administrator' : '新建管理员'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：管理员编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load administrators: ' : '管理员读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish
                ? 'Search name, description, authentication profile or role...'
                : '搜索名称、描述、身份验证配置文件或角色...'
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
            icon={query ? <Search size={24} /> : <UserCog size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching administrators'
                  : '没有匹配的管理员'
                : isEnglish
                  ? 'No administrators yet'
                  : '还没有管理员'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a local administrator and assign a role, authentication profile and password profile.'
                  : '创建本地管理员，并为其分配角色、身份验证配置文件与密码配置文件。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>{isEnglish ? 'Clear search' : '清除搜索'}</Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={openCreate}
                  disabled={!canEdit}
                >
                  {isEnglish ? 'Add Administrator' : '新建管理员'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table" style={{ minWidth: 1280 }}>
                <thead>
                  <tr>
                    <th style={{ width: '10%' }}>{isEnglish ? 'Name' : '名称'}</th>
                    <th style={{ width: '9%' }}>{isEnglish ? 'Role' : '角色'}</th>
                    <th style={{ width: '13%' }}>
                      {isEnglish ? 'Authentication Profile' : '身份验证配置文件'}
                    </th>
                    <th style={{ width: '15%' }}>{isEnglish ? 'Description' : '描述'}</th>
                    <th style={{ width: '11%' }}>
                      {isEnglish ? 'Password Profile' : '密码配置文件'}
                    </th>
                    <th style={{ width: '9%' }}>
                      {isEnglish ? 'Client Certificate Authentication (Web)' : '客户端证书认证（Web）'}
                    </th>
                    <th style={{ width: '9%' }}>
                      {isEnglish ? 'Public Key Authentication (SSH)' : '公钥认证（SSH）'}
                    </th>
                    <th style={{ width: '5%' }}>{isEnglish ? 'Profile' : '配置文件'}</th>
                    <th style={{ width: '5%' }}>{isEnglish ? 'Locked User' : '锁定用户'}</th>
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
                          disabled={!canEdit}
                        >
                          {row.name}
                        </button>
                      </td>
                      <td>{row.roleLabel}</td>
                      <td>{row.authenticationProfile || <span className="muted">—</span>}</td>
                      <td>
                        <span className="cell-description" title={row.description}>
                          {row.description || '—'}
                        </span>
                      </td>
                      <td>{row.passwordProfile || <span className="muted">—</span>}</td>
                      <td>
                        {row.clientCertOnly ? (
                          <Badge tone="green">{isEnglish ? 'Yes' : '是'}</Badge>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        {row.publicKey ? (
                          <Badge tone="green">{isEnglish ? 'Yes' : '是'}</Badge>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        <span className="muted">—</span>
                      </td>
                      <td>
                        <span className="muted">—</span>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`}
                            onClick={() => openEdit(row)}
                            disabled={!canEdit}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={
                              row.name === session.username
                                ? isEnglish
                                  ? 'The signed-in administrator cannot be deleted here'
                                  : '不能在此删除当前登录的管理员'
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

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? 'New Administrator'
                : '新建管理员'
              : isEnglish
                ? `Edit Administrator “${editor.originalName}”`
                : `编辑管理员“${editor.originalName}”`
            : ''
        }
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={720}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <>
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                type="submit"
                form="administrator-editor-form"
                loading={saving}
                disabled={!editor.name.trim() || saving || !canEdit}
              >
                {isEnglish ? 'Save' : '保存'}
              </Button>
            </>
          ) : undefined
        }
      >
        {editor ? (
          <form id="administrator-editor-form" className="form-stack" onSubmit={submitEditor}>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="form-section-title">{isEnglish ? 'Basic Settings' : '基本设置'}</div>
            <Field
              label={isEnglish ? 'Name' : '名称'}
              required
              hint={
                isEnglish
                  ? 'Up to 63 letters, digits, dots, underscores, @ or hyphens.'
                  : '最多 63 个字符，仅支持字母、数字、点、下划线、@ 和短横线。'
              }
            >
              <TextInput
                value={editor.name}
                disabled={!editor.isNew || saving}
                maxLength={63}
                spellCheck={false}
                autoComplete="off"
                autoFocus={editor.isNew}
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </Field>
            <Field label={isEnglish ? 'Description' : '描述'}>
              <TextInput
                value={editor.description}
                maxLength={1023}
                spellCheck={false}
                disabled={saving}
                onChange={(event) => updateEditor({ description: event.target.value })}
              />
            </Field>
            <div className="form-grid-2">
              <Field label={isEnglish ? 'Authentication Profile' : '身份验证配置文件'}>
                <SelectInput
                  value={editor.authenticationProfile}
                  disabled={saving}
                  onChange={(event) => updateEditor({ authenticationProfile: event.target.value })}
                >
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {includeCurrent(authProfiles, editor.authenticationProfile).map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              <Field label={isEnglish ? 'Password Profile' : '密码配置文件'}>
                <SelectInput
                  value={editor.passwordProfile}
                  disabled={saving}
                  onChange={(event) => updateEditor({ passwordProfile: event.target.value })}
                >
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {includeCurrent(passwordProfiles, editor.passwordProfile).map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </SelectInput>
              </Field>
            </div>
            <Field
              label={isEnglish ? 'Role' : '角色'}
              hint={
                isEnglish
                  ? 'Role-based administrator permissions. Dynamic role assignment is not supported on this page.'
                  : '基于角色的管理员权限；此页面不支持动态角色分配。'
              }
            >
              <SelectInput
                value={editor.roleToken}
                disabled={saving}
                onChange={(event) => updateEditor({ roleToken: event.target.value })}
              >
                {editor.roleToken === 'keep' ? (
                  <option value="keep">
                    {editor.roleLabel && editor.roleLabel !== '—'
                      ? editor.roleLabel
                      : isEnglish
                        ? 'Keep current permissions'
                        : '保留当前权限'}
                  </option>
                ) : null}
                {roleOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
                {editor.roleToken &&
                editor.roleToken !== 'keep' &&
                !roleOptions.some((option) => option.value === editor.roleToken) ? (
                  <option value={editor.roleToken}>{editor.roleLabel}</option>
                ) : null}
              </SelectInput>
            </Field>

            <div className="form-section-title">{isEnglish ? 'Authentication' : '认证'}</div>
            <div className="form-stack" style={{ gap: 8 }}>
              <Checkbox
                checked={editor.clientCertOnly}
                disabled={saving}
                label={
                  isEnglish
                    ? 'Use only client certificate authentication (Web)'
                    : '仅使用客户端证书认证（Web）'
                }
                onChange={(event) => updateEditor({ clientCertOnly: event.target.checked })}
              />
              <Checkbox
                checked={editor.usePublicKey}
                disabled={saving}
                label={
                  isEnglish
                    ? 'Use Public Key Authentication (SSH)'
                    : '使用公钥认证（SSH）'
                }
                onChange={(event) => updateEditor({ usePublicKey: event.target.checked })}
              />
            </div>
            {editor.usePublicKey ? (
              <Field label={isEnglish ? 'Public Key' : '公钥'} required>
                <Textarea
                  value={editor.publicKey}
                  spellCheck={false}
                  rows={3}
                  disabled={saving}
                  onChange={(event) => updateEditor({ publicKey: event.target.value })}
                />
              </Field>
            ) : null}

            <div className="form-section-title">{isEnglish ? 'Password' : '密码'}</div>
            <div className="form-grid-2">
              <Field
                label={isEnglish ? 'Password' : '密码'}
                required={editor.isNew}
                hint={
                  editor.isNew
                    ? undefined
                    : isEnglish
                      ? 'Leave blank to keep the current password.'
                      : '留空保持当前密码。'
                }
              >
                <TextInput
                  type="password"
                  value={editor.password}
                  maxLength={255}
                  autoComplete="new-password"
                  disabled={saving}
                  placeholder={
                    editor.isNew
                      ? undefined
                      : isEnglish
                        ? 'Leave blank to keep current password'
                        : '留空保持当前密码'
                  }
                  onChange={(event) => updateEditor({ password: event.target.value })}
                />
              </Field>
              <Field label={isEnglish ? 'Confirm Password' : '确认密码'} required={editor.isNew}>
                <TextInput
                  type="password"
                  value={editor.confirm}
                  maxLength={255}
                  autoComplete="new-password"
                  disabled={saving}
                  onChange={(event) => updateEditor({ confirm: event.target.value })}
                />
              </Field>
            </div>
            <Notice tone="info">
              {isEnglish
                ? 'The password is write-only. It is converted to a PAN-OS phash on the device and never read back.'
                : '密码为只写字段，由设备转换为 PAN-OS phash 后保存，不会回读显示。'}
            </Notice>
          </form>
        ) : null}
      </Drawer>
    </div>
  )
}
