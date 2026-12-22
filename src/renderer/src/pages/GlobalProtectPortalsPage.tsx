import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  DoorOpen,
  Pencil,
  Plus,
  RefreshCw,
  Trash2
} from 'lucide-react'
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
import { uniqueCopyName } from '../lib/copyName'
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
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import {
  GpClientAuthEditor,
  applyGpLocalAddress,
  buildGpClientAuthNode,
  collectGpInterfaceNames,
  gpChild,
  gpEntryNames,
  gpReadBool,
  gpReadText,
  gpRemoveChildren,
  gpSetBool,
  gpSetText,
  readGpClientAuthRows,
  readGpLocalAddress,
  type GpClientAuthRow
} from './gpShared'
import './GlobalProtectGatewaysPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const IP_FAMILIES = [
  { value: 'ipv4', label: 'IPv4 Only', labelZh: '仅 IPv4' },
  { value: 'ipv6', label: 'IPv6 Only', labelZh: '仅 IPv6' },
  { value: 'ipv4_ipv6', label: 'IPv4 and IPv6', labelZh: 'IPv4 与 IPv6' }
]

export interface PortalEditor {
  isNew: boolean
  originalName: string
  name: string
  localInterface: string
  ipFamily: string
  localIp: string
  sslProfile: string
  certProfile: string
  logSuccess: boolean
  logFail: boolean
  logSetting: string
  customLoginPage: string
  customHomePage: string
  customHelpPage: string
  clientAuthRows: GpClientAuthRow[]
  entry: XmlElement | null
}

export function readEditor(entry: XmlElement): Omit<PortalEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  const portalConfig = gpChild(entry, 'portal-config')
  const local = readGpLocalAddress(portalConfig)
  return {
    localInterface: local.localInterface,
    ipFamily: local.ipFamily,
    localIp: local.localIp,
    sslProfile: gpReadText(portalConfig, 'ssl-tls-service-profile'),
    certProfile: gpReadText(portalConfig, 'certificate-profile'),
    logSuccess: gpReadBool(portalConfig, 'log-success'),
    logFail: gpReadBool(portalConfig, 'log-fail', true),
    logSetting: gpReadText(portalConfig, 'log-setting'),
    customLoginPage: gpReadText(portalConfig, 'custom-login-page'),
    customHomePage: gpReadText(portalConfig, 'custom-home-page'),
    customHelpPage: gpReadText(portalConfig, 'custom-help-page'),
    clientAuthRows: readGpClientAuthRows(portalConfig)
  }
}

export function defaultEditor(): Omit<PortalEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  return {
    localInterface: '',
    ipFamily: 'ipv4',
    localIp: '',
    sslProfile: '',
    certProfile: '',
    logSuccess: false,
    logFail: true,
    logSetting: '',
    customLoginPage: '',
    customHomePage: '',
    customHelpPage: '',
    clientAuthRows: []
  }
}

export function applyEditor(editor: PortalEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  const existingConfig = editor.isNew ? null : gpChild(editor.entry, 'portal-config')
  const portalConfig = existingConfig ? cloneElement(existingConfig) : emptyElement('portal-config')
  applyGpLocalAddress(portalConfig, existingConfig, {
    localInterface: editor.localInterface.trim(),
    ipFamily: editor.ipFamily,
    localIp: editor.localIp.trim()
  })
  gpSetText(portalConfig, 'ssl-tls-service-profile', editor.sslProfile.trim())
  gpSetText(portalConfig, 'certificate-profile', editor.certProfile.trim())
  gpSetBool(portalConfig, 'log-success', editor.logSuccess)
  gpSetBool(portalConfig, 'log-fail', editor.logFail)
  gpSetText(portalConfig, 'log-setting', editor.logSetting.trim())
  gpSetText(portalConfig, 'custom-login-page', editor.customLoginPage.trim())
  gpSetText(portalConfig, 'custom-home-page', editor.customHomePage.trim())
  gpSetText(portalConfig, 'custom-help-page', editor.customHelpPage.trim())
  const existingAuth = existingConfig ? gpChild(existingConfig, 'client-auth') : null
  gpRemoveChildren(portalConfig, 'client-auth')
  if (editor.clientAuthRows.length > 0) {
    portalConfig.children.push(buildGpClientAuthNode(editor.clientAuthRows, existingAuth, true))
  }
  gpRemoveChildren(entry, 'portal-config')
  entry.children.push(portalConfig)
  return entry
}

export function validLocalIp(value: string): boolean {
  if (!value) return true
  const [address, mask, extra] = value.split('/')
  if (extra !== undefined || !address || !/^\d{1,3}$/.test(mask ?? '')) return false
  const prefix = Number(mask)
  if (address.includes(':')) return /^[0-9a-fA-F:]+$/.test(address) && prefix >= 0 && prefix <= 128
  const parts = address.split('.')
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255) && prefix >= 0 && prefix <= 32
}

export function validName(value: string): boolean {
  return /^[A-Za-z][A-Za-z0-9._-]*$/.test(value) && value.length <= 31
}

export function clientConfigCount(entry: XmlElement): number {
  const configs = gpChild(gpChild(entry, 'client-config'), 'configs')
  return (configs?.children ?? []).filter((child) => child.tag === 'entry').length
}

export function GlobalProtectPortalsPage(): JSX.Element {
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
    [vsysName]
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
  const [editor, setEditor] = useState<PortalEditor | null>(null)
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
        const ifaceSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }
        ]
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

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const data = readEditor(entry)
      return [
        entry.attributes.name ?? '',
        data.localInterface,
        data.sslProfile,
        ...data.clientAuthRows.map((row) => `${row.name} ${row.authProfile} ${row.os}`)
      ].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const interfaceOptions = useMemo(() => {
    const values = new Set(interfaces)
    if (editor?.localInterface) values.add(editor.localInterface)
    return [...values]
  }, [editor, interfaces])
  const sslOptions = useMemo(() => {
    const values = new Set(sslProfiles)
    if (editor?.sslProfile) values.add(editor.sslProfile)
    return [...values]
  }, [editor, sslProfiles])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultEditor(), entry: null })
    setDirty(false)
    setFormError('')
  }
  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, ...readEditor(entry), entry: cloneElement(entry) })
    setDirty(false)
    setFormError('')
  }
  const copyEntry = (entry: XmlElement): void => {
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 31)
    setEditor({ isNew: true, originalName: '', name, ...readEditor(entry), entry: null })
    setDirty(false)
    setFormError('')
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
    if (!editor.localInterface.trim()) {
      setFormError(isEnglish ? 'Select the local interface for the portal.' : '请选择门户的本地接口。')
      return
    }
    if (interfaces.length > 0 && !interfaces.includes(editor.localInterface)) {
      setFormError(isEnglish ? 'Select a local interface that exists on this device.' : '请选择设备上已存在的本地接口。')
      return
    }
    if (!validLocalIp(editor.localIp.trim())) {
      setFormError(isEnglish ? 'Local IP must include a mask, for example 192.168.240.1/24.' : '本地 IP 需为接口地址并包含掩码，例如 192.168.240.1/24。')
      return
    }
    const authNames = new Set<string>()
    for (let index = 0; index < editor.clientAuthRows.length; index += 1) {
      const row = editor.clientAuthRows[index]
      const rowName = row.name.trim()
      if (!rowName) {
        setFormError(isEnglish ? `Enter a name for authentication entry ${index + 1}.` : `请填写第 ${index + 1} 条认证配置的名称。`)
        return
      }
      if (rowName.length > 31) {
        setFormError(isEnglish ? `Authentication entry name ${index + 1} must be at most 31 characters.` : `第 ${index + 1} 条认证配置名称最多 31 个字符。`)
        return
      }
      if (authNames.has(rowName.toLowerCase())) {
        setFormError(isEnglish ? `Authentication entry name “${rowName}” is duplicated.` : `认证配置名称“${rowName}”重复。`)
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
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `GlobalProtect portal “${name}” created (not yet committed).` : `已创建 GlobalProtect 门户“${name}”（尚未提交）。`
          : isEnglish ? `GlobalProtect portal “${name}” saved (not yet committed).` : `已保存 GlobalProtect 门户“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setDirty(false)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const removeEntry = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete GlobalProtect Portal' : '删除 GlobalProtect 门户',
      message: isEnglish ? `Delete GlobalProtect portal “${name}”?` : `确定删除 GlobalProtect 门户“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'GlobalProtect clients using this portal will not be able to connect.']
        : ['删除会写入候选配置，提交后生效。', '使用此门户的 GlobalProtect 客户端将无法连接。'],
      confirmLabel: isEnglish ? 'Delete Portal' : '删除门户',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `GlobalProtect portal “${name}” deleted (not yet committed).` : `已删除 GlobalProtect 门户“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  return (
    <div className="page gp-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > GlobalProtect > Portals' : '网络 > GlobalProtect > 门户'}
        title={isEnglish ? 'GlobalProtect Portals' : 'GlobalProtect 门户'}
        description={isEnglish ? 'Configure GlobalProtect portals with local interface/TLS, client authentication entries, portal pages and TLS logging.' : '配置 GlobalProtect 门户：本地接口与 TLS、客户端认证、门户页面与 TLS 日志。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />
      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：GlobalProtect 门户编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load GlobalProtect portals: ' : 'GlobalProtect 门户读取失败：'}{error}
          <button type="button" className="text-link gp-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel gp-panel">
        <div className="panel-toolbar gp-toolbar">
          <SearchInput value={query} onChange={setQuery} placeholder={isEnglish ? 'Search portals, interfaces, auth profiles...' : '搜索门户、接口、认证配置...'} />
          <div className="toolbar-meta gp-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} portal(s)` : `共 ${filteredEntries.length} 个门户`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add GlobalProtect Portal' : '新建 GlobalProtect 门户'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<DoorOpen size={26} />}
            title={query ? (isEnglish ? 'No matching portals' : '没有匹配的门户') : (isEnglish ? 'No GlobalProtect portals yet' : '还没有 GlobalProtect 门户')}
            description={query ? (isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。') : (isEnglish ? 'Create a portal by choosing its local interface, optional TLS service profile and client authentication entries.' : '新建门户时选择本地接口、可选的 SSL/TLS 服务配置，并添加客户端认证配置。')}
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>{isEnglish ? 'Add GlobalProtect Portal' : '新建 GlobalProtect 门户'}</Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table gp-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Portal Name' : '门户名称'}</th>
                  <th>{isEnglish ? 'Local Address / TLS' : '本地地址 / TLS'}</th>
                  <th>{isEnglish ? 'Client Authentication' : '客户端认证'}</th>
                  <th>{isEnglish ? 'Pages & Logging' : '页面与日志'}</th>
                  <th>{isEnglish ? 'Client Configs' : '客户端配置'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const data = readEditor(entry)
                  const configs = clientConfigCount(entry)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="gp-name">
                          <span className="gp-icon"><DoorOpen size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td>
                        <div className="gp-kv">
                          <code className="gp-code">{data.localInterface || '—'}</code>
                          <small>{data.ipFamily === 'ipv4_ipv6' ? 'IPv4 + IPv6' : data.ipFamily}{data.localIp ? ` · ${data.localIp}` : ''}{data.sslProfile ? ` · TLS ${data.sslProfile}` : ''}</small>
                        </div>
                      </td>
                      <td>
                        {data.clientAuthRows.length > 0 ? (
                          <div className="gp-chips">
                            {data.clientAuthRows.slice(0, 2).map((row) => <Badge tone="blue" key={row.originalName || row.name}>{row.name} · {row.authProfile}</Badge>)}
                            {data.clientAuthRows.length > 2 ? <span className="gp-more">+{data.clientAuthRows.length - 2}</span> : null}
                          </div>
                        ) : <span className="muted">{isEnglish ? 'Not configured' : '未配置'}</span>}
                      </td>
                      <td>
                        <div className="gp-kv">
                          <span>{data.logSuccess ? (isEnglish ? 'Log success' : '记录成功') : (isEnglish ? 'Success not logged' : '不记录成功')} · {data.logFail ? (isEnglish ? 'log fail' : '记录失败') : (isEnglish ? 'fail not logged' : '不记录失败')}</span>
                          <small>{data.customLoginPage || 'factory-default'}</small>
                        </div>
                      </td>
                      <td>{configs > 0 ? <Badge tone="green">{isEnglish ? `${configs} config(s)` : `${configs} 条配置`}</Badge> : <span className="muted">{isEnglish ? 'Advanced / preserved' : '高级配置 / 保留'}</span>}</td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyEntry(entry)} disabled={offline || loading}><Copy size={15} /></IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}><Pencil size={15} /></IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeEntry(entry)} disabled={offline || loading}><Trash2 size={15} /></IconButton>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={editor ? (editor.isNew ? (isEnglish ? 'Add GlobalProtect Portal' : '新建 GlobalProtect 门户') : (isEnglish ? `Edit “${editor.name}”` : `编辑 GlobalProtect 门户“${editor.name}”`)) : ''}
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={980}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="gp-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>{isEnglish ? 'Cancel' : '取消'}</Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>{isEnglish ? 'Save GlobalProtect Portal' : '保存 GlobalProtect 门户'}</Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="gp-editor">
            <section className="gp-section">
              <div className="gp-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <div className="gp-basic-grid">
                <Field label={isEnglish ? 'Portal Name' : '门户名称'} required hint={isEnglish ? 'Start with a letter, up to 31 letters, numbers, ".", "_" and "-", for example GP-Portal.' : '需以字母开头，最多 31 个字符，仅支持字母、数字、点、下划线和短横线，例如 GP-Portal。'}>
                  <TextInput value={editor.name} autoFocus={editor.isNew} disabled={!editor.isNew} spellCheck={false} autoComplete="off" maxLength={31} placeholder={isEnglish ? 'for example GP-Portal' : '例如 GP-Portal'} onChange={(event) => updateEditor({ name: event.target.value })} />
                </Field>
              </div>
            </section>

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'Local Address & TLS' : '本地地址与 TLS'}</h3>
                  <p>{isEnglish ? 'Choose the local interface and IP family; optional IPv4/IPv6 must match an address on the interface (include the mask). SSL/TLS service profiles come from Device > Certificate Management.' : '选择本地接口与地址族；可选本地 IP 需与接口地址匹配并包含掩码。SSL/TLS 服务配置来自 设备 > 证书管理。'}</p>
                </div>
              </div>
              <div className="gp-local-grid">
                <Field label={isEnglish ? 'Local Interface' : '本地接口'} required>
                  <SelectInput value={editor.localInterface} aria-label={isEnglish ? 'Local interface' : '本地接口'} onChange={(event) => updateEditor({ localInterface: event.target.value })}>
                    <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
                    {interfaceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'IP Address Family' : 'IP 地址族'}>
                  <SelectInput value={editor.ipFamily} aria-label={isEnglish ? 'IP address family' : 'IP 地址族'} onChange={(event) => updateEditor({ ipFamily: event.target.value })}>
                    {IP_FAMILIES.map((item) => <option key={item.value} value={item.value}>{isEnglish ? item.label : item.labelZh}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Local IP (optional)' : '本地 IP（可选）'} hint={isEnglish ? 'Only for interfaces with multiple addresses; include the mask.' : '仅接口有多个地址时填写，需包含掩码。'}>
                  <TextInput value={editor.localIp} spellCheck={false} autoComplete="off" placeholder="192.168.240.1/24" aria-label={isEnglish ? 'Local IP' : '本地 IP'} onChange={(event) => updateEditor({ localIp: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'SSL/TLS Service Profile' : 'SSL/TLS 服务配置'} hint={isEnglish ? 'Optional; select from existing profiles.' : '可选；从已有 SSL/TLS 服务配置中选择。'}>
                  <SelectInput value={editor.sslProfile} aria-label={isEnglish ? 'SSL/TLS service profile' : 'SSL/TLS 服务配置'} onChange={(event) => updateEditor({ sslProfile: event.target.value })}>
                    <option value="">{isEnglish ? 'Not set (optional)' : '未设置（可选）'}</option>
                    {sslOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Certificate Profile (optional)' : '证书配置文件（可选）'} hint={isEnglish ? 'Certificate profile used to authenticate clients.' : '用于验证客户端证书的配置文件名称。'}>
                  <TextInput value={editor.certProfile} spellCheck={false} autoComplete="off" placeholder={isEnglish ? 'Certificate profile name' : '证书配置文件名称'} aria-label={isEnglish ? 'Certificate profile' : '证书配置文件'} onChange={(event) => updateEditor({ certProfile: event.target.value })} />
                </Field>
              </div>
              {interfaces.length === 0 ? <Notice tone="warning">{isEnglish ? 'No interfaces were found; create an interface under Network > Interfaces first.' : '尚未找到可用接口，请先到 网络 > 接口 创建接口。'}</Notice> : null}
            </section>

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'Client Authentication' : '客户端认证'}</h3>
                  <p>{isEnglish ? 'Add one or more authentication entries; each entry selects an OS and an existing authentication profile.' : '添加一个或多个认证条目：每个条目选择客户端系统与已有认证配置文件。'}</p>
                </div>
              </div>
              <GpClientAuthEditor rows={editor.clientAuthRows} onChange={(rows) => updateEditor({ clientAuthRows: rows })} authProfiles={authProfiles} isEnglish={isEnglish} allowUseDefaultBrowser />
            </section>

            <section className="gp-section">
              <div className="gp-section-head">
                <div>
                  <h3>{isEnglish ? 'Portal Pages & TLS Logging' : '门户页面与 TLS 日志'}</h3>
                  <p>{isEnglish ? 'Select factory-default or an existing custom response page for portal pages and choose which TLS handshakes are logged.' : '为门户页面选择 factory-default 或已有自定义响应页面，并选择记录哪些 TLS 握手日志。'}</p>
                </div>
              </div>
              <div className="gp-page-grid">
                <Field label={isEnglish ? 'Custom Login Page' : '自定义登录页面'} hint={isEnglish ? 'Select factory-default or an existing custom response page.' : '选择 factory-default 或已存在的自定义响应页面。'}>
                  <SelectInput value={editor.customLoginPage} aria-label={isEnglish ? 'Custom login page' : '自定义登录页面'} onChange={(event) => updateEditor({ customLoginPage: event.target.value })}>
                    <option value="">factory-default</option>
                    {editor.customLoginPage && editor.customLoginPage !== 'factory-default' ? <option value={editor.customLoginPage}>{editor.customLoginPage}</option> : null}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Custom Home Page' : '自定义主页'} hint={isEnglish ? 'Select factory-default or an existing custom response page.' : '选择 factory-default 或已存在的自定义响应页面。'}>
                  <SelectInput value={editor.customHomePage} aria-label={isEnglish ? 'Custom home page' : '自定义主页'} onChange={(event) => updateEditor({ customHomePage: event.target.value })}>
                    <option value="">factory-default</option>
                    {editor.customHomePage && editor.customHomePage !== 'factory-default' ? <option value={editor.customHomePage}>{editor.customHomePage}</option> : null}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Custom Help Page' : '自定义帮助页面'} hint={isEnglish ? 'Optional; select factory-default or an existing custom response page.' : '可选；选择 factory-default 或已存在的自定义响应页面。'}>
                  <SelectInput value={editor.customHelpPage} aria-label={isEnglish ? 'Custom help page' : '自定义帮助页面'} onChange={(event) => updateEditor({ customHelpPage: event.target.value })}>
                    <option value="">factory-default</option>
                    {editor.customHelpPage && editor.customHelpPage !== 'factory-default' ? <option value={editor.customHelpPage}>{editor.customHelpPage}</option> : null}
                  </SelectInput>
                </Field>
              </div>
              <div className="gp-log-checks">
                <Checkbox checked={editor.logSuccess} label={isEnglish ? 'Log Successful TLS Handshakes' : '记录成功 TLS 握手'} onChange={(event) => updateEditor({ logSuccess: event.target.checked })} />
                <Checkbox checked={editor.logFail} label={isEnglish ? 'Log Unsuccessful TLS Handshakes' : '记录失败 TLS 握手'} onChange={(event) => updateEditor({ logFail: event.target.checked })} />
              </div>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="gp-editor-note">
              {isEnglish ? 'Advanced portal sections such as client configurations, clientless VPN, satellite configuration, authentication overrides and log settings are preserved when editing.' : '编辑已有门户时，客户端配置、无客户端 VPN、卫星配置、认证覆盖与日志设置等高级内容会原样保留。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
