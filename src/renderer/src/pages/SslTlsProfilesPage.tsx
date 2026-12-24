import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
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
import {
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
import './SslTlsProfilesPage.css'

const BASE_XPATH = '/config/shared/ssl-tls-service-profile'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'ssl-tls-service-profile' }]
const CERT_STEPS: PathStep[] = [{ key: 'shared' }, { key: 'certificate' }]
const VERSIONS = ['tls1-0', 'tls1-1', 'tls1-2', 'tls1-3'] as const

export type TlsVersion = (typeof VERSIONS)[number]

export interface SslTlsEditor {
  isNew: boolean
  originalName: string
  name: string
  certificate: string
  minVersion: TlsVersion
  maxVersion: TlsVersion
  keyxchgRsa: boolean
  keyxchgDhe: boolean
  keyxchgEcdhe: boolean
  encAes128Cbc: boolean
  encAes256Cbc: boolean
  encAes128Gcm: boolean
  encAes256Gcm: boolean
  encChacha20: boolean
  authSha1: boolean
  authSha256: boolean
  authSha384: boolean
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function readBool(parent: XmlElement | null | undefined, tag: string, fallback = true): boolean {
  const value = readText(parent, tag)
  if (value === 'yes') return true
  if (value === 'no') return false
  return fallback
}

function setText(parent: XmlElement, tag: string, value: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}

function setBool(parent: XmlElement, tag: string, value: boolean): void {
  setText(parent, tag, value ? 'yes' : 'no')
}

function readVersion(value: string, fallback: TlsVersion): TlsVersion {
  return (VERSIONS as readonly string[]).includes(value) ? (value as TlsVersion) : fallback
}

export function readSslTls(entry: XmlElement): Omit<SslTlsEditor, 'isNew' | 'originalName' | 'entry'> {
  const protocol = childOf(entry, 'protocol-settings')
  return {
    name: entry.attributes.name ?? '',
    certificate: readText(entry, 'certificate'),
    minVersion: readVersion(readText(protocol, 'min-version'), 'tls1-2'),
    maxVersion: readVersion(readText(protocol, 'max-version'), 'tls1-3'),
    keyxchgRsa: readBool(protocol, 'keyxchg-algo-rsa'),
    keyxchgDhe: readBool(protocol, 'keyxchg-algo-dhe'),
    keyxchgEcdhe: readBool(protocol, 'keyxchg-algo-ecdhe'),
    encAes128Cbc: readBool(protocol, 'enc-algo-aes-128-cbc'),
    encAes256Cbc: readBool(protocol, 'enc-algo-aes-256-cbc'),
    encAes128Gcm: readBool(protocol, 'enc-algo-aes-128-gcm'),
    encAes256Gcm: readBool(protocol, 'enc-algo-aes-256-gcm'),
    encChacha20: readBool(protocol, 'enc-algo-aes-chacha20-poly1305'),
    authSha1: readBool(protocol, 'auth-algo-sha1'),
    authSha256: readBool(protocol, 'auth-algo-sha256'),
    authSha384: readBool(protocol, 'auth-algo-sha384')
  }
}

export function defaultSslTls(): Omit<SslTlsEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  return {
    certificate: '',
    minVersion: 'tls1-2',
    maxVersion: 'tls1-3',
    keyxchgRsa: true,
    keyxchgDhe: true,
    keyxchgEcdhe: true,
    encAes128Cbc: true,
    encAes256Cbc: true,
    encAes128Gcm: true,
    encAes256Gcm: true,
    encChacha20: true,
    authSha1: true,
    authSha256: true,
    authSha384: true
  }
}

export function applySslTls(editor: SslTlsEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setText(entry, 'certificate', editor.certificate.trim())
  entry.children = entry.children.filter((child) => child.tag !== 'protocol-settings')
  const protocol = emptyElement('protocol-settings')
  setText(protocol, 'min-version', editor.minVersion)
  setText(protocol, 'max-version', editor.maxVersion)
  setBool(protocol, 'keyxchg-algo-rsa', editor.keyxchgRsa)
  setBool(protocol, 'keyxchg-algo-dhe', editor.keyxchgDhe)
  setBool(protocol, 'keyxchg-algo-ecdhe', editor.keyxchgEcdhe)
  setBool(protocol, 'enc-algo-aes-128-cbc', editor.encAes128Cbc)
  setBool(protocol, 'enc-algo-aes-256-cbc', editor.encAes256Cbc)
  setBool(protocol, 'enc-algo-aes-128-gcm', editor.encAes128Gcm)
  setBool(protocol, 'enc-algo-aes-256-gcm', editor.encAes256Gcm)
  setBool(protocol, 'enc-algo-aes-chacha20-poly1305', editor.encChacha20)
  setBool(protocol, 'auth-algo-sha1', editor.authSha1)
  setBool(protocol, 'auth-algo-sha256', editor.authSha256)
  setBool(protocol, 'auth-algo-sha384', editor.authSha384)
  entry.children.push(protocol)
  return entry
}

export function validateSslTls(editor: SslTlsEditor, isEnglish: boolean, entries: XmlElement[], certificates: string[]): string | null {
  const name = editor.name.trim()
  if (!name) return isEnglish ? 'Enter an SSL/TLS service profile name.' : '请输入 SSL/TLS 服务配置文件名称。'
  if (name.length > 127) return isEnglish ? 'SSL/TLS service profile name can be up to 127 characters.' : 'SSL/TLS 服务配置文件名称最多 127 个字符。'
  if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
    return isEnglish ? 'An SSL/TLS service profile with this name already exists.' : '已存在同名 SSL/TLS 服务配置文件。'
  }
  if (!editor.certificate.trim()) return isEnglish ? 'Select a certificate for the SSL/TLS service profile.' : '请为 SSL/TLS 服务配置文件选择证书。'
  if (!certificates.includes(editor.certificate.trim())) return isEnglish ? 'Select an existing certificate for the SSL/TLS service profile.' : '请选择设备上已存在的证书。'
  if (VERSIONS.indexOf(editor.minVersion) > VERSIONS.indexOf(editor.maxVersion)) {
    return isEnglish ? 'Minimum TLS version cannot be higher than the maximum TLS version.' : '最低 TLS 版本不能高于最高 TLS 版本。'
  }
  return null
}

export function SslTlsProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [certificates, setCertificates] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<SslTlsEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const [profileResult, certResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE_XPATH })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/certificate' })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        setEntries((parseConfigResponse(profileResult.raw, STEPS)?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        setCertificates((parseConfigResponse(certResult.raw, CERT_STEPS)?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? ''))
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
  }, [reloadKey])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return [...entries]
      .sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
      .map((entry) => ({ entry, name: entry.attributes.name ?? '', data: readSslTls(entry) }))
      .filter(({ name, data }) => !needle || [name, data.certificate, data.minVersion, data.maxVersion].join(' ').toLowerCase().includes(needle))
  }, [entries, query])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultSslTls(), entry: null })
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, ...readSslTls(entry), entry: cloneElement(entry) })
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }

  const updateEditor = (patch: Partial<SslTlsEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const updateMinVersion = (value: TlsVersion): void => {
    if (!editor) return
    const maxVersion = VERSIONS.indexOf(value) > VERSIONS.indexOf(editor.maxVersion) ? value : editor.maxVersion
    updateEditor({ minVersion: value, maxVersion })
  }

  const updateMaxVersion = (value: TlsVersion): void => {
    if (!editor) return
    const minVersion = VERSIONS.indexOf(value) < VERSIONS.indexOf(editor.minVersion) ? value : editor.minVersion
    updateEditor({ maxVersion: value, minVersion })
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    const validationError = validateSslTls({ ...editor, name }, isEnglish, entries, certificates)
    if (validationError) {
      setFormError(validationError)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applySslTls({ ...editor, name })
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: BASE_XPATH, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${BASE_XPATH}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `SSL/TLS service profile “${name}” created (not yet committed).` : `已创建 SSL/TLS 服务配置文件“${name}”（尚未提交）。`
        : isEnglish ? `SSL/TLS service profile “${name}” saved (not yet committed).` : `已保存 SSL/TLS 服务配置文件“${name}”（尚未提交）。`, 'success')
      setEditor(null)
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
      title: isEnglish ? 'Delete SSL/TLS Service Profile' : '删除 SSL/TLS 服务配置文件',
      message: isEnglish ? `Delete SSL/TLS service profile “${name}”?` : `确定删除 SSL/TLS 服务配置文件“${name}”吗？`,
      confirmLabel: isEnglish ? 'Delete Profile' : '删除配置',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Portals, gateways or services referencing this profile may be affected.'] : ['删除会写入候选配置，提交后生效。', '引用此配置的门户、网关或服务可能受到影响。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE_XPATH}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `SSL/TLS service profile “${name}” deleted (not yet committed).` : `已删除 SSL/TLS 服务配置文件“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  return (
    <div className="page ssl-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Certificate Management' : '设备 > 证书管理'}
        title={isEnglish ? 'SSL/TLS Service Profiles' : 'SSL/TLS 服务配置文件'}
        description={isEnglish ? 'Configure the certificate, TLS protocol versions and allowed key exchange, encryption and authentication algorithms.' : '配置证书、TLS 协议版本以及允许的密钥交换、加密与认证算法。'}
        actions={<Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>{isEnglish ? 'Refresh' : '刷新'}</Button>}
      />
      <section className="panel">
        <div className="toolbar">
          <SearchInput value={query} onChange={setQuery} placeholder={isEnglish ? 'Search SSL/TLS service profiles...' : '搜索 SSL/TLS 服务配置文件...'} />
          <div className="toolbar-meta"><span>{isEnglish ? `${rows.length} profile(s)` : `共 ${rows.length} 条`}</span><Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>{isEnglish ? 'Add SSL/TLS Service Profile' : '新建 SSL/TLS 服务配置文件'}</Button></div>
        </div>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        {loading ? <SkeletonRows rows={4} /> : rows.length === 0 ? (
          <EmptyState icon={<Plus size={26} />} title={isEnglish ? 'No SSL/TLS service profiles' : '尚无 SSL/TLS 服务配置文件'} description={isEnglish ? 'Create a profile to secure portals, gateways and services.' : '创建服务配置文件以保护门户、网关与服务。'} />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Certificate' : '证书'}</th><th>{isEnglish ? 'TLS Versions' : 'TLS 版本'}</th><th>{isEnglish ? 'Algorithms' : '算法'}</th><th>{isEnglish ? 'Actions' : '操作'}</th></tr></thead>
              <tbody>
                {rows.map(({ entry, name, data }) => (
                  <tr key={name}>
                    <td><strong>{name}</strong></td>
                    <td>{data.certificate || '—'}</td>
                    <td>{data.minVersion} – {data.maxVersion}</td>
                    <td>{isEnglish ? 'Configured' : '已配置'}</td>
                    <td className="col-actions"><div className="row-actions">
                      <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}><Pencil size={15} /></IconButton>
                      <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeEntry(entry)} disabled={offline || loading}><Trash2 size={15} /></IconButton>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <Drawer
        open={editor !== null}
        title={editor ? (editor.isNew ? (isEnglish ? 'Add SSL/TLS Service Profile' : '新建 SSL/TLS 服务配置文件') : (isEnglish ? `Edit “${editor.name}”` : `编辑 SSL/TLS 服务配置文件“${editor.name}”`)) : ''}
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={900}
        onClose={closeEditor}
        footer={editor ? (
          <div className="ssl-footer">
            <Button variant="secondary" onClick={closeEditor} disabled={saving}>{isEnglish ? 'Cancel' : '取消'}</Button>
            <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>{isEnglish ? 'Save SSL/TLS Service Profile' : '保存 SSL/TLS 服务配置文件'}</Button>
          </div>
        ) : undefined}
      >
        {editor ? (
          <div className="ssl-editor">
            <section className="ssl-section">
              <h3>{isEnglish ? 'Basic Settings' : '基本设置'}</h3>
              <div className="form-grid-2">
                <Field label={isEnglish ? 'Name' : '名称'} required hint={isEnglish ? 'Up to 127 characters.' : '最多 127 个字符。'}>
                  <TextInput value={editor.name} disabled={!editor.isNew} maxLength={127} spellCheck={false} autoComplete="off" aria-label={isEnglish ? 'SSL/TLS service profile name' : 'SSL/TLS 服务配置文件名称'} onChange={(event) => updateEditor({ name: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Certificate' : '证书'} required hint={isEnglish ? 'Certificate used by this service profile.' : '此服务配置文件使用的证书。'}>
                  <SelectInput value={editor.certificate} aria-label={isEnglish ? 'Certificate' : '证书'} onChange={(event) => updateEditor({ certificate: event.target.value })}>
                    <option value="">{isEnglish ? 'Select a certificate...' : '请选择证书...'}</option>
                    {certificates.map((name) => <option key={name} value={name}>{name}</option>)}
                    {editor.certificate && !certificates.includes(editor.certificate) ? <option value={editor.certificate}>{editor.certificate}</option> : null}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Minimum TLS Version' : '最低 TLS 版本'}>
                  <SelectInput value={editor.minVersion} aria-label={isEnglish ? 'Minimum TLS version' : '最低 TLS 版本'} onChange={(event) => updateMinVersion(event.target.value as TlsVersion)}>
                    {VERSIONS.map((version) => <option key={version} value={version}>{version}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Maximum TLS Version' : '最高 TLS 版本'}>
                  <SelectInput value={editor.maxVersion} aria-label={isEnglish ? 'Maximum TLS version' : '最高 TLS 版本'} onChange={(event) => updateMaxVersion(event.target.value as TlsVersion)}>
                    {VERSIONS.map((version) => <option key={version} value={version}>{version}</option>)}
                  </SelectInput>
                </Field>
              </div>
            </section>
            <section className="ssl-section">
              <h3>{isEnglish ? 'Key Exchange Algorithms' : '密钥交换算法'}</h3>
              <div className="ssl-checks">
                <Checkbox checked={editor.keyxchgRsa} label="RSA" onChange={(event) => updateEditor({ keyxchgRsa: event.target.checked })} />
                <Checkbox checked={editor.keyxchgDhe} label="DHE" onChange={(event) => updateEditor({ keyxchgDhe: event.target.checked })} />
                <Checkbox checked={editor.keyxchgEcdhe} label="ECDHE" onChange={(event) => updateEditor({ keyxchgEcdhe: event.target.checked })} />
              </div>
            </section>
            <section className="ssl-section">
              <h3>{isEnglish ? 'Encryption Algorithms' : '加密算法'}</h3>
              <div className="ssl-checks">
                <Checkbox checked={editor.encAes128Cbc} label="AES-128-CBC" onChange={(event) => updateEditor({ encAes128Cbc: event.target.checked })} />
                <Checkbox checked={editor.encAes256Cbc} label="AES-256-CBC" onChange={(event) => updateEditor({ encAes256Cbc: event.target.checked })} />
                <Checkbox checked={editor.encAes128Gcm} label="AES-128-GCM" onChange={(event) => updateEditor({ encAes128Gcm: event.target.checked })} />
                <Checkbox checked={editor.encAes256Gcm} label="AES-256-GCM" onChange={(event) => updateEditor({ encAes256Gcm: event.target.checked })} />
                <Checkbox checked={editor.encChacha20} label="AES-CHACHA20-POLY1305" onChange={(event) => updateEditor({ encChacha20: event.target.checked })} />
              </div>
            </section>
            <section className="ssl-section">
              <h3>{isEnglish ? 'Authentication Algorithms' : '认证算法'}</h3>
              <div className="ssl-checks">
                <Checkbox checked={editor.authSha1} label="SHA1" onChange={(event) => updateEditor({ authSha1: event.target.checked })} />
                <Checkbox checked={editor.authSha256} label="SHA256" onChange={(event) => updateEditor({ authSha256: event.target.checked })} />
                <Checkbox checked={editor.authSha384} label="SHA384" onChange={(event) => updateEditor({ authSha384: event.target.checked })} />
              </div>
            </section>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
