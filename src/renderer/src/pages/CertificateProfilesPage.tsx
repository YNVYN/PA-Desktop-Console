import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileBadge, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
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
import './CertificateProfilesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const BASE_XPATH = `/config/shared/certificate-profile`
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'certificate-profile' }]
const CERT_STEPS: PathStep[] = [{ key: 'shared' }, { key: 'certificate' }]

export type CertProfileUsername = '' | 'subject-common-name' | 'subject-alt-email' | 'subject-alt-principal-name'

export interface CertProfileCaRow {
  key: string
  name: string
  defaultOcspUrl: string
  ocspVerifyCert: string
  templateName: string
}

export interface CertProfileEditor {
  isNew: boolean
  originalName: string
  name: string
  usernameField: CertProfileUsername
  domain: string
  useCrl: boolean
  useOcsp: boolean
  crlTimeout: string
  ocspTimeout: string
  certStatusTimeout: string
  ocspExcludeNonce: boolean
  blockUnknown: boolean
  blockTimeout: boolean
  blockUnauthenticated: boolean
  blockExpired: boolean
  caRows: CertProfileCaRow[]
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function readBool(parent: XmlElement | null | undefined, tag: string, fallback = false): boolean {
  const value = readText(parent, tag)
  if (value === 'yes') return true
  if (value === 'no') return false
  return fallback
}

function setText(parent: XmlElement, tag: string, value: string): void {
  removeChildren(parent, tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}

function setBool(parent: XmlElement, tag: string, value: boolean): void {
  setText(parent, tag, value ? 'yes' : 'no')
}

function readUsernameField(entry: XmlElement): CertProfileUsername {
  const node = childOf(entry, 'username-field')
  const subject = readText(node, 'subject')
  if (subject === 'common-name') return 'subject-common-name'
  const alt = readText(node, 'subject-alt')
  if (alt === 'email') return 'subject-alt-email'
  if (alt === 'principal-name') return 'subject-alt-principal-name'
  return ''
}

export function readCertProfile(entry: XmlElement, createKey: () => string): Omit<CertProfileEditor, 'isNew' | 'originalName' | 'entry'> {
  const ca = childOf(entry, 'CA')
  return {
    name: entry.attributes.name ?? '',
    usernameField: readUsernameField(entry),
    domain: readText(entry, 'domain'),
    useCrl: readBool(entry, 'use-crl'),
    useOcsp: readBool(entry, 'use-ocsp'),
    crlTimeout: readText(entry, 'crl-receive-timeout') || '5',
    ocspTimeout: readText(entry, 'ocsp-receive-timeout') || '5',
    certStatusTimeout: readText(entry, 'cert-status-timeout') || '5',
    ocspExcludeNonce: readBool(entry, 'ocsp-exclude-nonce'),
    blockUnknown: readBool(entry, 'block-unknown-cert'),
    blockTimeout: readBool(entry, 'block-timeout-cert'),
    blockUnauthenticated: readBool(entry, 'block-unauthenticated-cert'),
    blockExpired: readBool(entry, 'block-expired-cert'),
    caRows: (ca?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((row) => ({
      key: `ca-${createKey()}`,
      name: row.attributes.name ?? '',
      defaultOcspUrl: readText(row, 'default-ocsp-url'),
      ocspVerifyCert: readText(row, 'ocsp-verify-cert'),
      templateName: readText(row, 'template-name')
    }))
  }
}

export function defaultCertProfile(): Omit<CertProfileEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  return {
    usernameField: '',
    domain: '',
    useCrl: false,
    useOcsp: false,
    crlTimeout: '5',
    ocspTimeout: '5',
    certStatusTimeout: '5',
    ocspExcludeNonce: false,
    blockUnknown: false,
    blockTimeout: false,
    blockUnauthenticated: false,
    blockExpired: false,
    caRows: []
  }
}

export function applyCertProfile(editor: CertProfileEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  removeChildren(entry, 'username-field')
  if (editor.usernameField) {
    const username = emptyElement('username-field')
    if (editor.usernameField === 'subject-common-name') {
      const subject = emptyElement('subject')
      subject.text = 'common-name'
      username.children.push(subject)
    } else {
      const subjectAlt = emptyElement('subject-alt')
      subjectAlt.text = editor.usernameField === 'subject-alt-email' ? 'email' : 'principal-name'
      username.children.push(subjectAlt)
    }
    entry.children.push(username)
  }
  setText(entry, 'domain', editor.domain.trim())
  setBool(entry, 'use-crl', editor.useCrl)
  setBool(entry, 'use-ocsp', editor.useOcsp)
  setText(entry, 'crl-receive-timeout', editor.crlTimeout.trim())
  setText(entry, 'ocsp-receive-timeout', editor.ocspTimeout.trim())
  setText(entry, 'cert-status-timeout', editor.certStatusTimeout.trim())
  setBool(entry, 'ocsp-exclude-nonce', editor.ocspExcludeNonce)
  setBool(entry, 'block-unknown-cert', editor.blockUnknown)
  setBool(entry, 'block-timeout-cert', editor.blockTimeout)
  setBool(entry, 'block-unauthenticated-cert', editor.blockUnauthenticated)
  setBool(entry, 'block-expired-cert', editor.blockExpired)
  removeChildren(entry, 'CA')
  const caRows = editor.caRows.filter((row) => row.name.trim())
  if (caRows.length > 0) {
    const ca = emptyElement('CA')
    for (const row of caRows) {
      const item = emptyElement('entry', { name: row.name.trim() })
      setText(item, 'default-ocsp-url', row.defaultOcspUrl.trim())
      setText(item, 'ocsp-verify-cert', row.ocspVerifyCert.trim())
      setText(item, 'template-name', row.templateName.trim())
      ca.children.push(item)
    }
    entry.children.push(ca)
  }
  return entry
}

export function validateCertProfile(editor: CertProfileEditor, isEnglish: boolean, entries: XmlElement[], certificates: string[]): string | null {
  const name = editor.name.trim()
  if (!name) return isEnglish ? 'Enter a certificate profile name.' : '请输入证书配置名称。'
  if (!/^[A-Za-z0-9_-]+$/.test(name) || name.length > 31) {
    return isEnglish ? 'Certificate profile name must be 1-31 letters, numbers, underscores or hyphens.' : '证书配置名称需为 1–31 个字符，仅支持字母、数字、下划线和短横线。'
  }
  if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
    return isEnglish ? 'A certificate profile with this name already exists.' : '已存在同名证书配置。'
  }
  if (editor.domain.trim() && (!/^[A-Za-z0-9._-]+$/.test(editor.domain.trim()) || editor.domain.trim().length > 63)) {
    return isEnglish ? 'User domain must be 1-63 letters, numbers, dots, underscores or hyphens.' : '用户域需为 1–63 个字符，仅支持字母、数字、点、下划线和短横线。'
  }
  for (const [value, labelZh, labelEn, min, max] of [
    [editor.crlTimeout, 'CRL 接收超时', 'CRL receive timeout', 1, 60],
    [editor.ocspTimeout, 'OCSP 接收超时', 'OCSP receive timeout', 1, 60],
    [editor.certStatusTimeout, '证书状态超时', 'Certificate status timeout', 0, 60]
  ] as const) {
    if (!/^\d+$/.test(value.trim()) || Number(value) < min || Number(value) > max) {
      return isEnglish ? `${labelEn} must be a whole number from ${min} to ${max} seconds.` : `${labelZh}必须是 ${min}–${max} 秒之间的整数。`
    }
  }
  const names = new Set<string>()
  for (const row of editor.caRows) {
    const caName = row.name.trim()
    if (!caName) return isEnglish ? 'Select a CA certificate for every CA row.' : '请为每条 CA 证书行选择证书。'
    if (caName.length > 63) return isEnglish ? 'Each CA certificate name can be up to 63 characters.' : '每条 CA 证书名称最多 63 个字符。'
    if (!certificates.includes(caName)) return isEnglish ? `CA certificate “${caName}” was not found on this device.` : `未在设备上找到 CA 证书“${caName}”。`
    const key = caName.toLowerCase()
    if (names.has(key)) return isEnglish ? `CA certificate “${caName}” is duplicated.` : `CA 证书“${caName}”重复。`
    names.add(key)
    if (row.defaultOcspUrl.trim() && (!/^https?:\/\/.+/.test(row.defaultOcspUrl.trim()) || row.defaultOcspUrl.trim().length > 255)) {
      return isEnglish ? 'Default OCSP URL must start with http:// or https:// and be up to 255 characters.' : '默认 OCSP URL 需以 http:// 或 https:// 开头，最多 255 个字符。'
    }
    if (row.ocspVerifyCert.trim() && !certificates.includes(row.ocspVerifyCert.trim())) {
      return isEnglish ? 'Select an existing OCSP verify certificate.' : '请选择设备上已存在的 OCSP 验证证书。'
    }
    if (row.templateName.trim().length > 255) return isEnglish ? 'Template name/OID can be up to 255 characters.' : '模板名称/OID 最多 255 个字符。'
  }
  return null
}

export function CertificateProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [certificates, setCertificates] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<CertProfileEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const nextKey = useCallback((): string => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, [])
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
      .map((entry) => ({ entry, name: entry.attributes.name ?? '', data: readCertProfile(entry, () => 'row') }))
      .filter(({ name, data }) => !needle || [name, data.usernameField, data.domain, ...data.caRows.map((row) => row.name)].join(' ').toLowerCase().includes(needle))
  }, [entries, query])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultCertProfile(), entry: null })
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, ...readCertProfile(entry, nextKey), entry: cloneElement(entry) })
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }

  const updateEditor = (patch: Partial<CertProfileEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const addCaRow = (): void => {
    if (!editor) return
    updateEditor({ caRows: [...editor.caRows, { key: `ca-${nextKey()}`, name: '', defaultOcspUrl: '', ocspVerifyCert: '', templateName: '' }] })
  }

  const updateCaRow = (key: string, patch: Partial<CertProfileCaRow>): void => {
    if (!editor) return
    updateEditor({ caRows: editor.caRows.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
  }

  const removeCaRow = (key: string): void => {
    if (!editor) return
    updateEditor({ caRows: editor.caRows.filter((row) => row.key !== key) })
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    const validationError = validateCertProfile({ ...editor, name }, isEnglish, entries, certificates)
    if (validationError) {
      setFormError(validationError)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyCertProfile({ ...editor, name })
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: BASE_XPATH, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${BASE_XPATH}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `Certificate profile “${name}” created (not yet committed).` : `已创建证书配置“${name}”（尚未提交）。`
        : isEnglish ? `Certificate profile “${name}” saved (not yet committed).` : `已保存证书配置“${name}”（尚未提交）。`, 'success')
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
      title: isEnglish ? 'Delete Certificate Profile' : '删除证书配置',
      message: isEnglish ? `Delete certificate profile “${name}”?` : `确定删除证书配置“${name}”吗？`,
      confirmLabel: isEnglish ? 'Delete Profile' : '删除配置',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE_XPATH}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `Certificate profile “${name}” deleted (not yet committed).` : `已删除证书配置“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  return (
    <div className="page cert-profile-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Certificate Management' : '设备 > 证书管理'}
        title={isEnglish ? 'Certificate Profiles' : '证书配置文件'}
        description={isEnglish ? 'Configure username extraction, CA certificates, CRL/OCSP verification, timeouts and certificate status blocking.' : '配置用户名来源、CA 证书、CRL/OCSP 验证、超时与证书状态阻断。'}
        actions={<Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>{isEnglish ? 'Refresh' : '刷新'}</Button>}
      />
      <section className="panel">
        <div className="toolbar">
          <SearchInput value={query} onChange={setQuery} placeholder={isEnglish ? 'Search certificate profiles...' : '搜索证书配置...'} />
          <div className="toolbar-meta"><span>{isEnglish ? `${rows.length} profile(s)` : `共 ${rows.length} 条`}</span><Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>{isEnglish ? 'Add Certificate Profile' : '新建证书配置'}</Button></div>
        </div>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        {loading ? <SkeletonRows rows={5} /> : rows.length === 0 ? (
          <EmptyState icon={<FileBadge size={26} />} title={isEnglish ? 'No certificate profiles' : '尚无证书配置'} description={isEnglish ? 'Create a profile to validate client certificates.' : '创建证书配置以验证客户端证书。'} />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Username Field' : '用户名字段'}</th><th>{isEnglish ? 'CA Certificates' : 'CA 证书'}</th><th>CRL / OCSP</th><th>{isEnglish ? 'Actions' : '操作'}</th></tr></thead>
              <tbody>
                {rows.map(({ entry, name, data }) => (
                  <tr key={name}>
                    <td><strong>{name}</strong></td>
                    <td>{data.usernameField || '—'}</td>
                    <td>{data.caRows.length > 0 ? data.caRows.map((row) => row.name).join(', ') : '—'}</td>
                    <td>{data.useCrl ? 'CRL' : '—'} / {data.useOcsp ? 'OCSP' : '—'}</td>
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
        title={editor ? (editor.isNew ? (isEnglish ? 'Add Certificate Profile' : '新建证书配置') : (isEnglish ? `Edit “${editor.name}”` : `编辑证书配置“${editor.name}”`)) : ''}
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={980}
        onClose={closeEditor}
        footer={editor ? (
          <div className="cert-profile-footer">
            <Button variant="secondary" onClick={closeEditor} disabled={saving}>{isEnglish ? 'Cancel' : '取消'}</Button>
            <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>{isEnglish ? 'Save Certificate Profile' : '保存证书配置'}</Button>
          </div>
        ) : undefined}
      >
        {editor ? (
          <div className="cert-profile-editor">
            <section className="cert-profile-section">
              <h3>{isEnglish ? 'Basic Settings' : '基本设置'}</h3>
              <div className="form-grid-2">
                <Field label={isEnglish ? 'Name' : '名称'} required hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 63 characters.' : '支持字母、数字、点、下划线和短横线，最多 63 个字符。'}>
                  <TextInput value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" aria-label={isEnglish ? 'Certificate profile name' : '证书配置名称'} onChange={(event) => updateEditor({ name: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'Username Field' : '用户名字段'} hint={isEnglish ? 'Optional source of the username from the client certificate.' : '可选：从客户端证书提取用户名的来源。'}>
                  <SelectInput value={editor.usernameField} aria-label={isEnglish ? 'Username field' : '用户名字段'} onChange={(event) => updateEditor({ usernameField: event.target.value as CertProfileUsername })}>
                    <option value="">{isEnglish ? 'Not set' : '未设置'}</option>
                    <option value="subject-common-name">{isEnglish ? 'Subject Common Name' : '主题通用名称'}</option>
                    <option value="subject-alt-email">{isEnglish ? 'Subject Alternative Name: Email' : '主题备用名称：Email'}</option>
                    <option value="subject-alt-principal-name">{isEnglish ? 'Subject Alternative Name: Principal Name' : '主题备用名称：Principal Name'}</option>
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'User Domain' : '用户域'} hint={isEnglish ? 'Optional domain appended to extracted usernames.' : '可选：附加到提取用户名的域。'}>
                  <TextInput value={editor.domain} spellCheck={false} maxLength={63} aria-label={isEnglish ? 'User domain' : '用户域'} onChange={(event) => updateEditor({ domain: event.target.value })} />
                </Field>
              </div>
            </section>
            <section className="cert-profile-section">
              <h3>{isEnglish ? 'CRL / OCSP Verification' : 'CRL / OCSP 验证'}</h3>
              <div className="cert-profile-checks">
                <Checkbox checked={editor.useCrl} label={isEnglish ? 'Use CRL' : '使用 CRL'} onChange={(event) => updateEditor({ useCrl: event.target.checked })} />
                <Checkbox checked={editor.useOcsp} label={isEnglish ? 'Use OCSP' : '使用 OCSP'} onChange={(event) => updateEditor({ useOcsp: event.target.checked })} />
                <Checkbox checked={editor.ocspExcludeNonce} label={isEnglish ? 'Exclude OCSP Nonce' : '排除 OCSP Nonce'} onChange={(event) => updateEditor({ ocspExcludeNonce: event.target.checked })} />
              </div>
              <div className="form-grid-3">
                <Field label={isEnglish ? 'CRL Receive Timeout (s)' : 'CRL 接收超时（秒）'}><TextInput aria-label={isEnglish ? 'CRL receive timeout' : 'CRL 接收超时'} value={editor.crlTimeout} spellCheck={false} onChange={(event) => updateEditor({ crlTimeout: event.target.value })} /></Field>
                <Field label={isEnglish ? 'OCSP Receive Timeout (s)' : 'OCSP 接收超时（秒）'}><TextInput aria-label={isEnglish ? 'OCSP receive timeout' : 'OCSP 接收超时'} value={editor.ocspTimeout} spellCheck={false} onChange={(event) => updateEditor({ ocspTimeout: event.target.value })} /></Field>
                <Field label={isEnglish ? 'Certificate Status Timeout (s)' : '证书状态超时（秒）'}><TextInput aria-label={isEnglish ? 'Certificate status timeout' : '证书状态超时'} value={editor.certStatusTimeout} spellCheck={false} onChange={(event) => updateEditor({ certStatusTimeout: event.target.value })} /></Field>
              </div>
              <div className="cert-profile-checks">
                <Checkbox checked={editor.blockUnknown} label={isEnglish ? 'Block if certificate status is unknown' : '证书状态未知时阻断'} onChange={(event) => updateEditor({ blockUnknown: event.target.checked })} />
                <Checkbox checked={editor.blockTimeout} label={isEnglish ? 'Block if status cannot be retrieved within timeout' : '超时无法获取状态时阻断'} onChange={(event) => updateEditor({ blockTimeout: event.target.checked })} />
                <Checkbox checked={editor.blockUnauthenticated} label={isEnglish ? 'Block if certificate was not issued to the authenticating device' : '证书非签发给认证设备时阻断'} onChange={(event) => updateEditor({ blockUnauthenticated: event.target.checked })} />
                <Checkbox checked={editor.blockExpired} label={isEnglish ? 'Block sessions with expired certificates' : '阻断使用过期证书的会话'} onChange={(event) => updateEditor({ blockExpired: event.target.checked })} />
              </div>
            </section>
            <section className="cert-profile-section">
              <div className="cert-profile-section-head"><h3>{isEnglish ? 'CA Certificates' : 'CA 证书'}</h3><Button variant="secondary" size="sm" icon={<Plus size={13} />} onClick={addCaRow}>{isEnglish ? 'Add CA Certificate' : '添加 CA 证书'}</Button></div>
              {editor.caRows.length === 0 ? <div className="cert-profile-empty">{isEnglish ? 'No CA certificates.' : '尚未配置 CA 证书。'}</div> : (
                <table className="cert-profile-ca-table">
                  <thead><tr><th>{isEnglish ? 'CA Certificate' : 'CA 证书'}</th><th>{isEnglish ? 'Default OCSP URL' : '默认 OCSP URL'}</th><th>{isEnglish ? 'OCSP Verify Certificate' : 'OCSP 验证证书'}</th><th>{isEnglish ? 'Template Name/OID' : '模板名称/OID'}</th><th /></tr></thead>
                  <tbody>
                    {editor.caRows.map((row, index) => (
                      <tr key={row.key}>
                        <td><SelectInput aria-label={isEnglish ? `CA certificate ${index + 1}` : `CA 证书 ${index + 1}`} value={row.name} onChange={(event) => updateCaRow(row.key, { name: event.target.value })}>
                          <option value="">{isEnglish ? 'Select a certificate...' : '请选择证书...'}</option>
                          {certificates.map((cert) => <option key={cert} value={cert}>{cert}</option>)}
                          {row.name && !certificates.includes(row.name) ? <option value={row.name}>{row.name}</option> : null}
                        </SelectInput></td>
                        <td><TextInput aria-label={isEnglish ? `Default OCSP URL ${index + 1}` : `默认 OCSP URL ${index + 1}`} value={row.defaultOcspUrl} spellCheck={false} onChange={(event) => updateCaRow(row.key, { defaultOcspUrl: event.target.value })} /></td>
                        <td><SelectInput aria-label={isEnglish ? `OCSP verify certificate ${index + 1}` : `OCSP 验证证书 ${index + 1}`} value={row.ocspVerifyCert} onChange={(event) => updateCaRow(row.key, { ocspVerifyCert: event.target.value })}>
                          <option value="">{isEnglish ? 'None' : '无'}</option>
                          {certificates.map((cert) => <option key={cert} value={cert}>{cert}</option>)}
                          {row.ocspVerifyCert && !certificates.includes(row.ocspVerifyCert) ? <option value={row.ocspVerifyCert}>{row.ocspVerifyCert}</option> : null}
                        </SelectInput></td>
                        <td><TextInput aria-label={isEnglish ? `Template name ${index + 1}` : `模板名称 ${index + 1}`} value={row.templateName} spellCheck={false} onChange={(event) => updateCaRow(row.key, { templateName: event.target.value })} /></td>
                        <td><IconButton label={isEnglish ? 'Remove CA certificate' : '移除 CA 证书'} tone="danger" onClick={() => removeCaRow(row.key)}><Trash2 size={14} /></IconButton></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
