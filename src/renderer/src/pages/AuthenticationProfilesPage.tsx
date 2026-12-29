import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  FileDown,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2
} from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  emptyElement,
  findElementAtPath,
  isMissingNodeError,
  parseConfigResponse,
  removeElementsAtPath,
  serializeElement,
  setElementTextAtPath
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Field,
  IconButton,
  Modal,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  Textarea,
  TextInput
} from '../components/ui'
import './AuthenticationProfilesPage.css'

const BASE = '/config/shared/authentication-profile'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'authentication-profile' }]
const AUTH_METHODS = [
  'none',
  'cloud',
  'local-database',
  'radius',
  'ldap',
  'kerberos',
  'tacplus',
  'saml-idp'
]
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
  /** Name of the profile being cloned so the source survives selection changes. */
  sourceKey: string | null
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

type EditState = {
  name: string
  entry: XmlElement
  type: string
  userDomain: string
  usernameModifier: string
  kerberosRealm: string
  kerberosKeytab: string
  failedAttempts: string
  lockoutTime: string
  enableFactors: boolean
  factors: string[]
  allowList: string
  methodFields: Record<string, string | boolean>
}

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

function readAtPath(root: XmlElement, path: string[]): string {
  return (findElementAtPath(root, path)?.text ?? '').trim()
}

function allowListOf(entry: XmlElement): string {
  return (childOf(entry, 'allow-list')?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
    .join(', ')
}

function factorsOf(entry: XmlElement): string {
  const mfa = childOf(entry, 'multi-factor-auth')
  const factors = childOf(mfa, 'factors')
  return (factors?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
    .join(', ')
}

function readMembers(root: XmlElement, tag: string): string[] {
  return (findElementAtPath(root, [tag])?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => (child.text ?? '').trim())
    .filter(Boolean)
}

function defaultMethodFields(type: string): Record<string, string | boolean> {
  const fields = AUTH_METHOD_FIELDS[type] ?? []
  return Object.fromEntries(
    fields.map((field) => [field.name, field.kind === 'checkbox' ? false : (field.defaultValue ?? '')])
  )
}

function readEditState(entry: XmlElement): EditState {
  const type = methodOf(entry)
  const methodFields = defaultMethodFields(type)
  for (const field of AUTH_METHOD_FIELDS[type] ?? []) {
    const value = readAtPath(entry, ['method', type, ...(field.xmlPath ?? [field.name])])
    methodFields[field.name] = field.kind === 'checkbox' ? value === 'yes' : value
  }
  const mfa = childOf(entry, 'multi-factor-auth')
  return {
    name: entry.attributes.name ?? '',
    entry,
    type,
    userDomain: textOf(entry, 'user-domain'),
    usernameModifier: readMembers(entry, 'username-modifier').join(', '),
    kerberosRealm: textOf(childOf(entry, 'single-sign-on'), 'realm'),
    kerberosKeytab: textOf(childOf(entry, 'single-sign-on'), 'kerberos-keytab'),
    failedAttempts: textOf(childOf(entry, 'lockout'), 'failed-attempts'),
    lockoutTime: textOf(childOf(entry, 'lockout'), 'lockout-time'),
    enableFactors: textOf(mfa, 'mfa-enable') === 'yes',
    factors: readMembers(mfa ?? emptyElement('multi-factor-auth'), 'factors'),
    allowList: readMembers(entry, 'allow-list').join(', '),
    methodFields
  }
}

function setTextOrRemove(root: XmlElement, path: string[], value: string): void {
  const trimmed = value.trim()
  if (trimmed) {
    setElementTextAtPath(root, path, trimmed)
    return
  }
  const existing = findElementAtPath(root, path)
  if (!existing) return
  if (existing.children.length === 0 && Object.keys(existing.attributes).length === 0) {
    removeElementsAtPath(root, path)
  } else {
    existing.text = ''
  }
}

function setMemberArray(root: XmlElement, tag: string, values: string[]): void {
  const cleaned = values.map((value) => value.trim()).filter(Boolean)
  const existing = root.children.find((child) => child.tag === tag)
  if (cleaned.length === 0) {
    if (!existing) return
    const hasUnknownContent =
      existing.children.some((child) => child.tag !== 'member') ||
      Object.keys(existing.attributes).length > 0 ||
      existing.text.trim() !== ''
    if (hasUnknownContent) {
      existing.children = existing.children.filter((child) => child.tag !== 'member')
    } else {
      root.children = root.children.filter((child) => child !== existing)
    }
    return
  }
  const array = existing ?? emptyElement(tag)
  if (!existing) root.children.push(array)
  array.children = [
    ...array.children.filter((child) => child.tag !== 'member'),
    ...cleaned.map((value) => {
      const member = emptyElement('member')
      member.text = value
      return member
    })
  ]
}

function removeIfEmpty(root: XmlElement, node: XmlElement): void {
  if (
    node.children.length === 0 &&
    node.text.trim() === '' &&
    Object.keys(node.attributes).length === 0
  ) {
    root.children = root.children.filter((child) => child !== node)
  }
}

function appendText(parent: XmlElement, tag: string, value: string): void {
  const text = value.trim()
  if (!text) return
  const node = emptyElement(tag)
  node.text = text
  parent.children.push(node)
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
  const members = value
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean)
  if (members.length === 0) return
  const array = emptyElement(tag)
  array.children.push(
    ...members.map((member) => {
      const node = emptyElement('member')
      node.text = member
      return node
    })
  )
  parent.children.push(array)
}

function buildMethodElement(type: string, fields: Record<string, string | boolean>): XmlElement {
  const method = emptyElement('method')
  const branch = emptyElement(AUTH_METHODS.includes(type) ? type : 'none')
  for (const field of AUTH_METHOD_FIELDS[type] ?? []) {
    const value = fields[field.name]
    const path = field.xmlPath ?? [field.name]
    if (field.kind === 'checkbox') {
      if (value === true) setElementTextAtPath(branch, path, 'yes')
    } else if (typeof value === 'string' && value.trim()) {
      setElementTextAtPath(branch, path, value.trim())
    }
  }
  method.children.push(branch)
  return method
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

function entryXPath(name: string): string {
  return `${BASE}/entry[@name='${name.replace(/'/g, '&apos;')}']`
}

function downloadCsv(filename: string, header: string[], rows: string[][]): void {
  const quote = (value: string): string => `"${value.replace(/"/g, '""')}"`
  const lines = rows.map((row) => row.map((cell) => quote(String(cell))).join(','))
  const blob = new Blob([[header.map(quote).join(','), ...lines].join('\r\n')], {
    type: 'text/csv;charset=utf-8'
  })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

export function AuthenticationProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [rows, setRows] = useState<AuthProfileRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editState, setEditState] = useState<EditState | null>(null)
  const [editTab, setEditTab] = useState<'authentication' | 'factors' | 'advanced'>('authentication')
  const [savingEdit, setSavingEdit] = useState(false)
  const [createState, setCreateState] = useState<CreateState>(null)
  const [createError, setCreateError] = useState('')
  const [createTab, setCreateTab] = useState<'authentication' | 'factors' | 'advanced'>('authentication')
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(
          window.pa.executeRawApi({ action: 'get', xpath: BASE })
        ).catch((failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' }
          throw failure
        })
        if (cancelled) return
        const node = parseConfigResponse(result.raw, STEPS)
        setRows(
          (node?.children ?? [])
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
            .sort((left, right) =>
              left.name.localeCompare(right.name, undefined, { numeric: true })
            )
        )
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
  }, [reloadKey])

  const visibleRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter(
      (row) =>
        !needle ||
        [row.name, row.method, row.serverProfile, row.others].join(' ').toLowerCase().includes(needle)
    )
  }, [query, rows])
  const selectedRows = useMemo(
    () => visibleRows.filter((row) => selectedKeys.includes(row.key)),
    [selectedKeys, visibleRows]
  )
  const hasSelection = selectedRows.length > 0
  const allVisibleSelected =
    visibleRows.length > 0 && visibleRows.every((row) => selectedKeys.includes(row.key))

  const methodLabel = (method: string): string => {
    const label = AUTH_METHOD_LABELS[method]
    return label ? (isEnglish ? label.en : label.zh) : method
  }

  const toggleRow = (key: string, checked: boolean): void => {
    setSelectedKeys((current) =>
      checked ? [...new Set([...current, key])] : current.filter((item) => item !== key)
    )
  }

  const toggleAllVisible = (checked: boolean): void => {
    setSelectedKeys(checked ? visibleRows.map((row) => row.key) : [])
  }

  const openEdit = (row: AuthProfileRow): void => {
    if (offline) return
    setEditState(readEditState(cloneElement(row.entry)))
    setEditTab('authentication')
  }

  const openCreate = (mode: 'add' | 'clone', explicitSource?: AuthProfileRow): void => {
    if (offline) return
    const source = mode === 'clone' ? (explicitSource ?? selectedRows[0]) : null
    if (mode === 'clone' && !source) return
    const type =
      mode === 'clone' && source
        ? AUTH_METHODS.includes(source.method)
          ? source.method
          : 'none'
        : 'none'
    setCreateState({
      mode,
      sourceKey: source?.key ?? null,
      name:
        mode === 'clone' && source
          ? uniqueCopyName(source.name, rows.map((row) => row.name), 63)
          : '',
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

  const requestCloseCreate = (): void => {
    if (creating) return
    setCreateState(null)
    setCreateError('')
  }

  const requestCloseEdit = (): void => {
    if (savingEdit) return
    setEditState(null)
  }

  const saveEdit = async (): Promise<void> => {
    if (!editState || savingEdit || offline) return
    setSavingEdit(true)
    try {
      const updated = cloneElement(editState.entry)
      setTextOrRemove(updated, ['user-domain'], editState.userDomain)
      setMemberArray(updated, 'username-modifier', editState.usernameModifier.split(/[,\n]/))
      if (editState.kerberosRealm.trim() || editState.kerberosKeytab.trim()) {
        setTextOrRemove(updated, ['single-sign-on', 'realm'], editState.kerberosRealm)
        setTextOrRemove(updated, ['single-sign-on', 'kerberos-keytab'], editState.kerberosKeytab)
      } else {
        const sso = childOf(updated, 'single-sign-on')
        if (sso) {
          setTextOrRemove(updated, ['single-sign-on', 'realm'], '')
          setTextOrRemove(updated, ['single-sign-on', 'kerberos-keytab'], '')
          removeIfEmpty(updated, sso)
        }
      }
      if (editState.failedAttempts.trim() || editState.lockoutTime.trim()) {
        setTextOrRemove(updated, ['lockout', 'failed-attempts'], editState.failedAttempts)
        setTextOrRemove(updated, ['lockout', 'lockout-time'], editState.lockoutTime)
      } else {
        const lockout = childOf(updated, 'lockout')
        if (lockout) {
          setTextOrRemove(updated, ['lockout', 'failed-attempts'], '')
          setTextOrRemove(updated, ['lockout', 'lockout-time'], '')
          removeIfEmpty(updated, lockout)
        }
      }
      const currentType = methodOf(updated)
      const existingMethod = childOf(updated, 'method')
      const existingBranch = existingMethod?.children.find((child) => child.tag === editState.type)
      if (currentType !== editState.type || !existingMethod || !existingBranch) {
        const next = buildMethodElement(editState.type, editState.methodFields)
        if (existingMethod) {
          const index = updated.children.indexOf(existingMethod)
          next.attributes = { ...existingMethod.attributes }
          updated.children[index] = next
        } else {
          updated.children.push(next)
        }
      } else {
        for (const field of AUTH_METHOD_FIELDS[editState.type] ?? []) {
          const value = editState.methodFields[field.name]
          const path = ['method', editState.type, ...(field.xmlPath ?? [field.name])]
          if (field.kind === 'checkbox') {
            if (value === true) setElementTextAtPath(updated, path, 'yes')
            else removeElementsAtPath(updated, path)
          } else {
            setTextOrRemove(updated, path, String(value ?? ''))
          }
        }
      }
      let mfa = childOf(updated, 'multi-factor-auth')
      if (editState.enableFactors || editState.factors.length > 0) {
        if (!mfa) {
          mfa = emptyElement('multi-factor-auth')
          updated.children.push(mfa)
        }
        setTextOrRemove(mfa, ['mfa-enable'], editState.enableFactors ? 'yes' : 'no')
        setMemberArray(mfa, 'factors', editState.factors)
      } else if (mfa) {
        removeElementsAtPath(mfa, ['mfa-enable'])
        removeElementsAtPath(mfa, ['factors'])
      }
      setMemberArray(updated, 'allow-list', editState.allowList.split(/[,\n]/))
      await unwrap(
        window.pa.executeRawApi({
          action: 'edit',
          xpath: entryXPath(editState.name),
          element: serializeElement(updated)
        })
      )
      notify(
        isEnglish
          ? `Authentication profile “${editState.name}” saved (not yet committed).`
          : `已保存身份验证配置文件“${editState.name}”（尚未提交）。`,
        'success'
      )
      setEditState(null)
      reload()
    } catch (saveError) {
      notify(
        `${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`,
        'error'
      )
    } finally {
      setSavingEdit(false)
    }
  }

  const createProfile = async (): Promise<void> => {
    if (!createState || creating || offline) return
    const name = createState.name.trim()
    if (!name) {
      setCreateError(isEnglish ? 'Enter a name.' : '请输入名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]{1,63}$/.test(name)) {
      setCreateError(
        isEnglish
          ? 'Name may contain up to 63 letters, digits, dots, underscores or hyphens.'
          : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'
      )
      return
    }
    if (rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setCreateError(
        isEnglish
          ? 'An authentication profile with this name already exists.'
          : '已存在同名身份验证配置文件。'
      )
      return
    }
    const source =
      createState.mode === 'clone'
        ? rows.find((row) => row.key === createState.sourceKey) ?? null
        : null
    if (createState.mode === 'clone' && !source) {
      setCreateError(
        isEnglish
          ? 'The profile to clone is no longer available.'
          : '要克隆的配置文件已不存在。'
      )
      return
    }
    setCreating(true)
    setCreateError('')
    try {
      const entry = source
        ? cloneElement(source.entry)
        : buildNewAuthenticationProfile({ ...createState, name })
      entry.attributes.name = name
      await unwrap(
        window.pa.executeRawApi({ action: 'set', xpath: BASE, element: serializeElement(entry) })
      )
      notify(
        isEnglish
          ? `Authentication profile “${name}” created (not yet committed).`
          : `已创建身份验证配置文件“${name}”（尚未提交）。`,
        'success'
      )
      setCreateState(null)
      setSelectedKeys([])
      reload()
    } catch (creationError) {
      setCreateError(
        `${isEnglish ? 'Creation failed: ' : '创建失败：'}${messageOf(creationError)}`
      )
    } finally {
      setCreating(false)
    }
  }

  const deleteRows = async (targets: AuthProfileRow[]): Promise<void> => {
    if (offline || targets.length === 0 || deleting) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Authentication Profile' : '删除身份验证配置文件',
      message:
        targets.length === 1
          ? isEnglish
            ? `Delete authentication profile “${targets[0].name}”?`
            : `确定删除身份验证配置文件“${targets[0].name}”吗？`
          : isEnglish
            ? `Delete ${targets.length} selected authentication profiles?`
            : `确定删除选中的 ${targets.length} 个身份验证配置文件吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    setDeleting(true)
    try {
      for (const row of targets) {
        await unwrap(
          window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(row.name) })
        )
      }
      notify(
        isEnglish
          ? `${targets.length} authentication profile(s) deleted (not yet committed).`
          : `已删除 ${targets.length} 个身份验证配置文件（尚未提交）。`,
        'success'
      )
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(
        `${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`,
        'error'
      )
    } finally {
      setDeleting(false)
    }
  }

  const exportCsv = (): void => {
    const header = [
      'Name',
      'Location',
      'Failed Attempts',
      'Lockout Time',
      'Allow List',
      'Authentication',
      'Server Profile',
      'Authentication Factors',
      'Others',
      'Locked Users'
    ]
    downloadCsv(
      'authentication-profiles.csv',
      header,
      visibleRows.map((row) => [
        row.name,
        'shared',
        row.failedAttempts,
        row.lockoutTime,
        row.allowList,
        row.method,
        row.serverProfile,
        row.factors,
        row.others,
        ''
      ])
    )
  }

  const createTitle = createState?.mode === 'clone'
    ? isEnglish
      ? 'Clone Authentication Profile'
      : '克隆身份验证配置文件'
    : isEnglish
      ? 'Authentication Profile'
      : '身份验证配置文件'

  const editTypeOptions = editState
    ? AUTH_METHODS.includes(editState.type)
      ? AUTH_METHODS
      : [...AUTH_METHODS, editState.type]
    : AUTH_METHODS

  return (
    <div className="page auth-profile-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Authentication Profile' : '设备 > 身份验证配置文件'}
        title={isEnglish ? 'Authentication Profile' : '身份验证配置文件'}
        description={
          isEnglish
            ? 'Manage shared authentication profiles, including authentication methods, lockout and multi-factor settings.'
            : '管理共享身份验证配置文件，包括认证方式、账号锁定与多因素设置。'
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
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={() => openCreate('add')}
              disabled={offline || loading}
            >
              {isEnglish ? 'New Authentication Profile' : '新建身份验证配置文件'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish
              ? 'Failed to load authentication profiles: '
              : '身份验证配置文件读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link auth-profile-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar auth-profile-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search authentication profiles...' : '搜索身份验证配置文件...'}
          />
          <div className="toolbar-meta auth-profile-toolbar-meta">
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${visibleRows.length} matched` : `筛选出 ${visibleRows.length} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${visibleRows.length} total` : `共 ${visibleRows.length} 条`}</span>
            )}
            {hasSelection ? (
              <Badge tone="neutral">
                {isEnglish ? `${selectedRows.length} selected` : `已选 ${selectedRows.length} 项`}
              </Badge>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              icon={<Copy size={14} />}
              onClick={() => openCreate('clone')}
              disabled={offline || selectedRows.length !== 1 || loading}
            >
              {isEnglish ? 'Clone' : '克隆'}
            </Button>
            <Button
              variant="danger"
              size="sm"
              icon={<Trash2 size={14} />}
              loading={deleting}
              onClick={() => void deleteRows(selectedRows)}
              disabled={offline || !hasSelection || loading || deleting}
            >
              {isEnglish ? 'Delete' : '删除'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={<FileDown size={14} />}
              onClick={exportCsv}
              disabled={visibleRows.length === 0}
            >
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={6} />
        ) : visibleRows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <KeyRound size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching authentication profiles'
                  : '没有匹配的身份验证配置文件'
                : isEnglish
                  ? 'No authentication profiles yet'
                  : '还没有身份验证配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile to define how users authenticate to the firewall.'
                  : '创建配置文件以定义用户登录防火墙的身份验证方式。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={() => openCreate('add')}
                  disabled={offline || loading}
                >
                  {isEnglish ? 'New Authentication Profile' : '新建身份验证配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table auth-profile-table">
              <colgroup>
                <col style={{ width: 40 }} />
                <col style={{ width: 180 }} />
                <col style={{ width: 100 }} />
                <col style={{ width: 120 }} />
                <col style={{ width: 120 }} />
                <col style={{ width: 190 }} />
                <col style={{ width: 140 }} />
                <col style={{ width: 180 }} />
                <col style={{ width: 160 }} />
                <col style={{ width: 140 }} />
                <col style={{ width: 110 }} />
                <col style={{ width: 132 }} />
              </colgroup>
              <thead>
                <tr>
                  <th className="auth-profile-select">
                    <Checkbox
                      checked={allVisibleSelected}
                      disabled={visibleRows.length === 0}
                      aria-label={isEnglish ? 'Select all profiles' : '选择所有配置文件'}
                      onChange={(event) => toggleAllVisible(event.target.checked)}
                    />
                  </th>
                  <th>{isEnglish ? 'Name' : '名称'}</th>
                  <th>{isEnglish ? 'Location' : '位置'}</th>
                  <th>{isEnglish ? 'Failed Attempts (#)' : '失败尝试次数'}</th>
                  <th>{isEnglish ? 'Lockout Time (min)' : '锁定时间（分钟）'}</th>
                  <th>{isEnglish ? 'Allow List' : '允许列表'}</th>
                  <th>{isEnglish ? 'Authentication' : '身份验证'}</th>
                  <th>{isEnglish ? 'Server Profile' : '服务器配置文件'}</th>
                  <th>{isEnglish ? 'Authentication Factors' : '认证因素'}</th>
                  <th>{isEnglish ? 'Others' : '其他'}</th>
                  <th>{isEnglish ? 'Locked Users' : '已锁定用户'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => (
                  <tr key={row.key}>
                    <td className="auth-profile-select">
                      <Checkbox
                        checked={selectedKeys.includes(row.key)}
                        aria-label={
                          isEnglish ? `Select ${row.name}` : `选择 ${row.name}`
                        }
                        onChange={(event) => toggleRow(row.key, event.target.checked)}
                      />
                    </td>
                    <td>
                      {offline ? (
                        <strong>{row.name}</strong>
                      ) : (
                        <button
                          type="button"
                          className="link-cell"
                          title={row.name}
                          onClick={() => openEdit(row)}
                        >
                          {row.name}
                        </button>
                      )}
                    </td>
                    <td>shared</td>
                    <td>{row.failedAttempts || '—'}</td>
                    <td>{row.lockoutTime || '—'}</td>
                    <td>{row.allowList || '—'}</td>
                    <td>{row.method}</td>
                    <td>{row.serverProfile || '—'}</td>
                    <td>{row.factors || '—'}</td>
                    <td>{row.others || '—'}</td>
                    <td>—</td>
                    <td className="col-actions">
                      <div className="row-actions">
                        <IconButton
                          label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`}
                          onClick={() => openEdit(row)}
                          disabled={offline || loading}
                        >
                          <Pencil size={15} />
                        </IconButton>
                        <IconButton
                          label={isEnglish ? `Clone ${row.name}` : `克隆 ${row.name}`}
                          onClick={() => openCreate('clone', row)}
                          disabled={offline || loading}
                        >
                          <Copy size={15} />
                        </IconButton>
                        <IconButton
                          label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`}
                          tone="danger"
                          onClick={() => void deleteRows([row])}
                          disabled={offline || loading || deleting}
                        >
                          <Trash2 size={15} />
                        </IconButton>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        open={createState !== null}
        title={createTitle}
        width={680}
        onClose={requestCloseCreate}
        footer={
          createState ? (
            <>
              <Button variant="secondary" onClick={requestCloseCreate} disabled={creating}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                loading={creating}
                disabled={creating || offline}
                onClick={() => void createProfile()}
              >
                {createState.mode === 'clone'
                  ? isEnglish
                    ? 'Clone'
                    : '克隆'
                  : isEnglish
                    ? 'Create'
                    : '创建'}
              </Button>
            </>
          ) : undefined
        }
      >
        {createState ? (
          <div className="form-stack auth-profile-editor">
            <Field label={isEnglish ? 'Name' : '名称'} required>
              <TextInput
                value={createState.name}
                maxLength={63}
                spellCheck={false}
                autoComplete="off"
                autoFocus
                onChange={(event) =>
                  setCreateState((current) =>
                    current ? { ...current, name: event.target.value } : current
                  )
                }
              />
            </Field>
            {createState.mode === 'add' ? (
              <>
                <div
                  className="segmented auth-profile-tabs"
                  role="tablist"
                  aria-label={isEnglish ? 'Authentication profile sections' : '身份验证配置文件分区'}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={createTab === 'authentication'}
                    className={createTab === 'authentication' ? 'is-active' : ''}
                    onClick={() => setCreateTab('authentication')}
                  >
                    {isEnglish ? 'Authentication' : '认证'}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={createTab === 'factors'}
                    className={createTab === 'factors' ? 'is-active' : ''}
                    onClick={() => setCreateTab('factors')}
                  >
                    {isEnglish ? 'Factors' : '因素'}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={createTab === 'advanced'}
                    className={createTab === 'advanced' ? 'is-active' : ''}
                    onClick={() => setCreateTab('advanced')}
                  >
                    {isEnglish ? 'Advanced' : '高级'}
                  </button>
                </div>
                {createTab === 'authentication' ? (
                  <div className="form-stack">
                    <Field label={isEnglish ? 'Type' : '类型'}>
                      <SelectInput
                        value={createState.type}
                        onChange={(event) => {
                          const nextType = event.target.value
                          setCreateState((current) =>
                            current
                              ? {
                                  ...current,
                                  type: nextType,
                                  methodFields: defaultMethodFields(nextType)
                                }
                              : current
                          )
                        }}
                      >
                        {AUTH_METHODS.map((method) => (
                          <option key={method} value={method}>
                            {methodLabel(method)}
                          </option>
                        ))}
                      </SelectInput>
                    </Field>
                    <Field label={isEnglish ? 'User Domain' : '用户域'}>
                      <TextInput
                        value={createState.userDomain}
                        maxLength={255}
                        spellCheck={false}
                        autoComplete="off"
                        onChange={(event) =>
                          setCreateState((current) =>
                            current ? { ...current, userDomain: event.target.value } : current
                          )
                        }
                      />
                    </Field>
                    <Field label={isEnglish ? 'Username Modifier' : '用户名修饰符'}>
                      <TextInput
                        value={createState.usernameModifier}
                        maxLength={255}
                        spellCheck={false}
                        autoComplete="off"
                        onChange={(event) =>
                          setCreateState((current) =>
                            current
                              ? { ...current, usernameModifier: event.target.value }
                              : current
                          )
                        }
                      />
                    </Field>
                    {(AUTH_METHOD_FIELDS[createState.type] ?? []).map((field) =>
                      field.kind === 'checkbox' ? (
                        <Checkbox
                          key={field.name}
                          checked={Boolean(createState.methodFields[field.name])}
                          label={isEnglish ? field.en : field.zh}
                          onChange={(event) =>
                            setCreateState((current) =>
                              current
                                ? {
                                    ...current,
                                    methodFields: {
                                      ...current.methodFields,
                                      [field.name]: event.target.checked
                                    }
                                  }
                                : current
                            )
                          }
                        />
                      ) : (
                        <Field key={field.name} label={isEnglish ? field.en : field.zh}>
                          <TextInput
                            type={field.kind === 'number' ? 'number' : 'text'}
                            value={String(createState.methodFields[field.name] ?? '')}
                            maxLength={255}
                            spellCheck={false}
                            autoComplete="off"
                            onChange={(event) =>
                              setCreateState((current) =>
                                current
                                  ? {
                                      ...current,
                                      methodFields: {
                                        ...current.methodFields,
                                        [field.name]: event.target.value
                                      }
                                    }
                                  : current
                              )
                            }
                          />
                        </Field>
                      )
                    )}
                    <fieldset className="auth-profile-fieldset">
                      <legend>{isEnglish ? 'Single Sign On' : '单点登录'}</legend>
                      <Field label={isEnglish ? 'Kerberos Realm' : 'Kerberos 域'}>
                        <TextInput
                          value={createState.kerberosRealm}
                          maxLength={255}
                          spellCheck={false}
                          autoComplete="off"
                          onChange={(event) =>
                            setCreateState((current) =>
                              current
                                ? { ...current, kerberosRealm: event.target.value }
                                : current
                            )
                          }
                        />
                      </Field>
                      <Field label="Kerberos Keytab">
                        <TextInput
                          value={createState.kerberosKeytab}
                          maxLength={4096}
                          spellCheck={false}
                          autoComplete="off"
                          onChange={(event) =>
                            setCreateState((current) =>
                              current
                                ? { ...current, kerberosKeytab: event.target.value }
                                : current
                            )
                          }
                        />
                      </Field>
                    </fieldset>
                  </div>
                ) : null}
                {createTab === 'factors' ? (
                  <div className="form-stack">
                    <Checkbox
                      checked={createState.enableFactors}
                      label={
                        isEnglish
                          ? 'Enable Additional Authentication Factors'
                          : '启用额外身份验证因素'
                      }
                      onChange={(event) =>
                        setCreateState((current) =>
                          current ? { ...current, enableFactors: event.target.checked } : current
                        )
                      }
                    />
                    <div className="auth-profile-note">
                      {isEnglish
                        ? 'Additional factor membership can be configured in the full profile editor after creation.'
                        : '创建后可在完整配置文件编辑器中继续配置额外认证因素。'}
                    </div>
                  </div>
                ) : null}
                {createTab === 'advanced' ? (
                  <div className="form-stack">
                    <Field label={isEnglish ? 'Failed Attempts' : '失败尝试次数'}>
                      <TextInput
                        type="number"
                        min={0}
                        max={65535}
                        value={createState.failedAttempts}
                        onChange={(event) =>
                          setCreateState((current) =>
                            current
                              ? { ...current, failedAttempts: event.target.value }
                              : current
                          )
                        }
                      />
                    </Field>
                    <Field label={isEnglish ? 'Lockout Time (min)' : '锁定时间（分钟）'}>
                      <TextInput
                        type="number"
                        min={0}
                        max={65535}
                        value={createState.lockoutTime}
                        onChange={(event) =>
                          setCreateState((current) =>
                            current ? { ...current, lockoutTime: event.target.value } : current
                          )
                        }
                      />
                    </Field>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="auth-profile-note">
                {isEnglish
                  ? 'Copies all settings from the selected profile.'
                  : '将复制所选配置文件的全部设置。'}
              </div>
            )}
            <div className="auth-profile-note">
              {isEnglish
                ? 'After creation, click the profile name to edit the remaining fields.'
                : '创建后可点击配置文件名称继续编辑其余字段。'}
            </div>
            {createError ? <Notice tone="danger">{createError}</Notice> : null}
          </div>
        ) : null}
      </Modal>

      <Modal
        open={editState !== null}
        title={
          editState
            ? isEnglish
              ? `Authentication Profile — ${editState.name}`
              : `身份验证配置文件 — ${editState.name}`
            : ''
        }
        width={680}
        onClose={requestCloseEdit}
        footer={
          editState ? (
            <>
              <Button variant="secondary" onClick={requestCloseEdit} disabled={savingEdit}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                loading={savingEdit}
                disabled={savingEdit || offline}
                onClick={() => void saveEdit()}
              >
                {isEnglish ? 'Save' : '保存'}
              </Button>
            </>
          ) : undefined
        }
      >
        {editState ? (
          <div className="form-stack auth-profile-editor">
            <div
              className="segmented auth-profile-tabs"
              role="tablist"
              aria-label={isEnglish ? 'Authentication profile sections' : '身份验证配置文件分区'}
            >
              <button
                type="button"
                role="tab"
                aria-selected={editTab === 'authentication'}
                className={editTab === 'authentication' ? 'is-active' : ''}
                onClick={() => setEditTab('authentication')}
              >
                {isEnglish ? 'Authentication' : '认证'}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={editTab === 'factors'}
                className={editTab === 'factors' ? 'is-active' : ''}
                onClick={() => setEditTab('factors')}
              >
                {isEnglish ? 'Factors' : '因素'}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={editTab === 'advanced'}
                className={editTab === 'advanced' ? 'is-active' : ''}
                onClick={() => setEditTab('advanced')}
              >
                {isEnglish ? 'Advanced' : '高级'}
              </button>
            </div>
            {editTab === 'authentication' ? (
              <div className="form-stack">
                <Field label={isEnglish ? 'Name' : '名称'}>
                  <TextInput value={editState.name} disabled />
                </Field>
                <Field label={isEnglish ? 'Type' : '类型'}>
                  <SelectInput
                    value={editState.type}
                    onChange={(event) => {
                      const nextType = event.target.value
                      setEditState((current) =>
                        current
                          ? { ...current, type: nextType, methodFields: defaultMethodFields(nextType) }
                          : current
                      )
                    }}
                  >
                    {editTypeOptions.map((method) => (
                      <option key={method} value={method}>
                        {methodLabel(method)}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'User Domain' : '用户域'}>
                  <TextInput
                    value={editState.userDomain}
                    maxLength={255}
                    spellCheck={false}
                    onChange={(event) =>
                      setEditState((current) =>
                        current ? { ...current, userDomain: event.target.value } : current
                      )
                    }
                  />
                </Field>
                <Field label={isEnglish ? 'Username Modifier' : '用户名修饰符'}>
                  <TextInput
                    value={editState.usernameModifier}
                    maxLength={255}
                    spellCheck={false}
                    onChange={(event) =>
                      setEditState((current) =>
                        current ? { ...current, usernameModifier: event.target.value } : current
                      )
                    }
                  />
                </Field>
                {(AUTH_METHOD_FIELDS[editState.type] ?? []).map((field) =>
                  field.kind === 'checkbox' ? (
                    <Checkbox
                      key={field.name}
                      checked={Boolean(editState.methodFields[field.name])}
                      label={isEnglish ? field.en : field.zh}
                      onChange={(event) =>
                        setEditState((current) =>
                          current
                            ? {
                                ...current,
                                methodFields: {
                                  ...current.methodFields,
                                  [field.name]: event.target.checked
                                }
                              }
                            : current
                        )
                      }
                    />
                  ) : (
                    <Field key={field.name} label={isEnglish ? field.en : field.zh}>
                      <TextInput
                        type={field.kind === 'number' ? 'number' : 'text'}
                        value={String(editState.methodFields[field.name] ?? '')}
                        maxLength={255}
                        spellCheck={false}
                        onChange={(event) =>
                          setEditState((current) =>
                            current
                              ? {
                                  ...current,
                                  methodFields: {
                                    ...current.methodFields,
                                    [field.name]: event.target.value
                                  }
                                }
                              : current
                          )
                        }
                      />
                    </Field>
                  )
                )}
                <fieldset className="auth-profile-fieldset">
                  <legend>{isEnglish ? 'Single Sign On' : '单点登录'}</legend>
                  <Field label={isEnglish ? 'Kerberos Realm' : 'Kerberos 域'}>
                    <TextInput
                      value={editState.kerberosRealm}
                      maxLength={255}
                      spellCheck={false}
                      onChange={(event) =>
                        setEditState((current) =>
                          current ? { ...current, kerberosRealm: event.target.value } : current
                        )
                      }
                    />
                  </Field>
                  <Field label="Kerberos Keytab">
                    <TextInput
                      value={editState.kerberosKeytab}
                      maxLength={4096}
                      spellCheck={false}
                      onChange={(event) =>
                        setEditState((current) =>
                          current ? { ...current, kerberosKeytab: event.target.value } : current
                        )
                      }
                    />
                  </Field>
                </fieldset>
                <div className="auth-profile-note">
                  {isEnglish
                    ? 'Fields not shown here are preserved unchanged.'
                    : '未在此显示的字段会原样保留。'}
                </div>
              </div>
            ) : null}
            {editTab === 'factors' ? (
              <div className="form-stack">
                <Checkbox
                  checked={editState.enableFactors}
                  label={
                    isEnglish
                      ? 'Enable Additional Authentication Factors'
                      : '启用额外身份验证因素'
                  }
                  onChange={(event) =>
                    setEditState((current) =>
                      current ? { ...current, enableFactors: event.target.checked } : current
                    )
                  }
                />
                <div className="auth-profile-factors">
                  {editState.factors.map((factor, index) => (
                    <div className="auth-profile-factor-row" key={`factor-${index}`}>
                      <TextInput
                        value={factor}
                        maxLength={63}
                        spellCheck={false}
                        aria-label={
                          isEnglish ? `Authentication factor ${index + 1}` : `认证因素 ${index + 1}`
                        }
                        placeholder={
                          isEnglish ? 'Factor profile name' : '因素配置文件名称'
                        }
                        onChange={(event) =>
                          setEditState((current) =>
                            current
                              ? {
                                  ...current,
                                  factors: current.factors.map((item, itemIndex) =>
                                    itemIndex === index ? event.target.value : item
                                  )
                                }
                              : current
                          )
                        }
                      />
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          setEditState((current) =>
                            current
                              ? {
                                  ...current,
                                  factors: current.factors.filter(
                                    (_, itemIndex) => itemIndex !== index
                                  )
                                }
                              : current
                          )
                        }
                      >
                        {isEnglish ? 'Remove' : '移除'}
                      </Button>
                    </div>
                  ))}
                </div>
                <div>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Plus size={14} />}
                    disabled={editState.factors.length >= 3}
                    onClick={() =>
                      setEditState((current) =>
                        current ? { ...current, factors: [...current.factors, ''] } : current
                      )
                    }
                  >
                    {isEnglish ? 'Add Factor' : '添加因素'}
                  </Button>
                </div>
                <div className="auth-profile-note">
                  {isEnglish
                    ? 'Authentication factors are used only for Authentication Policy.'
                    : '认证因素仅用于身份验证策略。'}
                </div>
              </div>
            ) : null}
            {editTab === 'advanced' ? (
              <div className="form-stack">
                <Field
                  label={isEnglish ? 'Allow List' : '允许列表'}
                  hint={
                    isEnglish
                      ? 'One IP address or subnet per line.'
                      : '每行一个 IP 地址或子网。'
                  }
                >
                  <Textarea
                    value={editState.allowList}
                    rows={4}
                    spellCheck={false}
                    placeholder={
                      isEnglish ? 'One IP address or subnet per line' : '每行一个 IP 地址或子网'
                    }
                    onChange={(event) =>
                      setEditState((current) =>
                        current ? { ...current, allowList: event.target.value } : current
                      )
                    }
                  />
                </Field>
                <fieldset className="auth-profile-fieldset">
                  <legend>{isEnglish ? 'Account Lockout' : '账号锁定'}</legend>
                  <Field label={isEnglish ? 'Failed Attempts' : '失败尝试次数'}>
                    <TextInput
                      type="number"
                      min={0}
                      max={65535}
                      value={editState.failedAttempts}
                      onChange={(event) =>
                        setEditState((current) =>
                          current
                            ? { ...current, failedAttempts: event.target.value }
                            : current
                        )
                      }
                    />
                  </Field>
                  <Field label={isEnglish ? 'Lockout Time (min)' : '锁定时间（分钟）'}>
                    <TextInput
                      type="number"
                      min={0}
                      max={65535}
                      value={editState.lockoutTime}
                      onChange={(event) =>
                        setEditState((current) =>
                          current ? { ...current, lockoutTime: event.target.value } : current
                        )
                      }
                    />
                  </Field>
                </fieldset>
                <div className="auth-profile-note">
                  {isEnglish
                    ? 'Fields not shown here are preserved unchanged.'
                    : '未在此显示的字段会原样保留。'}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
