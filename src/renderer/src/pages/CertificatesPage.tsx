import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, Plus, RefreshCw, ShieldCheck, Trash2, Upload } from 'lucide-react'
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
import './CertificatesPage.css'

const BASE_XPATH = '/config/shared/certificate'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'certificate' }]
const SSL_DECRYPT_XPATH = '/config/shared/ssl-decrypt'
const SSL_STEPS: PathStep[] = [{ key: 'shared' }, { key: 'ssl-decrypt' }]

export type CertificateAttributeKind = 'C' | 'ST' | 'L' | 'O' | 'OU' | 'EMAIL' | 'ALT_EMAIL' | 'DNS' | 'IP'

export interface CertificateAttribute {
  kind: CertificateAttributeKind
  value: string
}

export interface CertificateRow {
  name: string
  commonName: string
  ca: boolean
  status: string
  notBefore: string
  notAfter: string
  algorithm: string
  subject: string
  issuer: string
  hasKey: boolean
  cloudSecretName: string
  /** True for predefined (device-owned) certificates that cannot be edited. */
  readonly?: boolean
}

export interface TrustedCaRow {
  name: string
  subject: string
  issuer: string
  notBefore: string
  notAfter: string
  status: string
}

export interface CertificateGenerateForm {
  name: string
  commonName: string
  bits: '2048' | '3072' | '4096' | '256' | '384' | '521'
  digest: 'sha256' | 'sha384' | 'sha512'
  algorithm: 'RSA' | 'ECDSA'
  ca: boolean
  days: string
  blockPrivateKey: boolean
  ocspResponder: string
  signedBy: string
  attributes: CertificateAttribute[]
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

export function readCertificate(entry: XmlElement, options: { readonly?: boolean } = {}): CertificateRow {
  const name = entry.attributes.name ?? ''
  const commonName = readText(entry, 'common-name')
  const subjectInt = readText(entry, 'subject-int')
  const subject = subjectInt || readText(entry, 'subject') || commonName
  const issuerInt = readText(entry, 'issuer-int')
  const issuer = issuerInt || readText(entry, 'issuer') || ''
  const keyRaw = readText(entry, 'private-key').toLowerCase()
  const keyOnHsm = readText(entry, 'private-key-on-hsm') === 'yes'
  const rawAlgorithm = readText(entry, 'algorithm')
  return {
    name,
    commonName,
    ca: readText(entry, 'ca') === 'yes',
    status: readText(entry, 'status') || 'valid',
    notBefore: readText(entry, 'not-valid-before'),
    notAfter: readText(entry, 'not-valid-after'),
    algorithm: rawAlgorithm.trim().toUpperCase() === 'EC' ? 'Elliptic Curve DSA' : rawAlgorithm,
    subject,
    issuer,
    hasKey: keyOnHsm || keyRaw === 'yes' || keyRaw === 'true' || keyRaw === 'dummy',
    cloudSecretName: readText(entry, 'cloud-secret-name'),
    readonly: options.readonly === true
  }
}

export function readTrustedCaCertificate(entry: XmlElement, excluded: Set<string>): TrustedCaRow {
  const name = entry.attributes.name ?? ''
  const stripLabel = (value: string, label: string): string => value.replace(new RegExp(`^${label}\\s*=\\s*`, 'i'), '')
  return {
    name,
    subject: stripLabel(readText(entry, 'subject') || readText(entry, 'subject-int'), 'subject'),
    issuer: stripLabel(readText(entry, 'issuer') || readText(entry, 'issuer-int'), 'issuer'),
    notBefore: readText(entry, 'not-valid-before'),
    notAfter: readText(entry, 'not-valid-after'),
    status: excluded.has(name) ? 'disabled' : 'valid'
  }
}

export function defaultCertificateGenerate(): CertificateGenerateForm {
  return {
    name: '',
    commonName: '',
    bits: '2048',
    digest: 'sha256',
    algorithm: 'RSA',
    ca: false,
    days: '30',
    blockPrivateKey: false,
    ocspResponder: '',
    signedBy: '',
    attributes: []
  }
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

function attributeValues(form: CertificateGenerateForm, kind: CertificateAttributeKind): string[] {
  return form.attributes
    .filter((attribute) => attribute.kind === kind)
    .map((attribute) => attribute.value.trim())
    .filter(Boolean)
}

export function buildCertificateGenerateCommand(form: CertificateGenerateForm): string {
  const attrs = (kind: CertificateAttributeKind): string[] => attributeValues(form, kind)
  const first = (kind: CertificateAttributeKind): string => attrs(kind)[0] ?? ''
  const members = (tag: string, values: string[]): string => values.length > 0
    ? `<${tag}>${values.map((value) => `<member>${escapeXml(value)}</member>`).join('')}</${tag}>`
    : ''
  const optional = [
    `<algorithm><${form.algorithm}><${form.algorithm.toLowerCase()}-nbits>${escapeXml(form.bits)}</${form.algorithm.toLowerCase()}-nbits></${form.algorithm}></algorithm>`,
    `<digest>${escapeXml(form.digest)}</digest>`,
    first('C') ? `<country-code>${escapeXml(first('C'))}</country-code>` : '',
    first('ST') ? `<state>${escapeXml(first('ST'))}</state>` : '',
    first('L') ? `<locality>${escapeXml(first('L'))}</locality>` : '',
    first('O') ? `<organization>${escapeXml(first('O'))}</organization>` : '',
    members('organization-unit', attrs('OU')),
    first('EMAIL') ? `<email>${escapeXml(first('EMAIL'))}</email>` : '',
    `<ca>${form.ca ? 'yes' : 'no'}</ca>`,
    members('hostname', attrs('DNS')),
    members('ip', attrs('IP')),
    members('alt-email', attrs('ALT_EMAIL')),
    form.signedBy.trim() ? `<signed-by>${escapeXml(form.signedBy.trim())}</signed-by>` : '',
    form.days.trim() ? `<days-till-expiry>${escapeXml(form.days.trim())}</days-till-expiry>` : '',
    form.ocspResponder.trim() ? `<ocsp-responder-url>${escapeXml(form.ocspResponder.trim())}</ocsp-responder-url>` : '',
    form.blockPrivateKey ? '<block-private-key>yes</block-private-key>' : ''
  ].join('')
  return `<request><certificate><generate><certificate-name>${escapeXml(form.name.trim())}</certificate-name><name>${escapeXml(form.commonName.trim())}</name>${optional}</generate></certificate></request>`
}

export function buildCertificateRenewCommand(name: string, days: string): string {
  return `<request><certificate><renew><certificate-name>${escapeXml(name)}</certificate-name><days-till-expiry>${escapeXml(days.trim())}</days-till-expiry></renew></certificate></request>`
}

export function buildCertificateRevokeCommand(name: string): string {
  return `<request><certificate><revoke><certificate-name>${escapeXml(name)}</certificate-name></revoke></certificate></request>`
}

export function validateCertificateRenewDays(days: string, isEnglish: boolean): string | null {
  const daysValue = days.trim()
  if (!/^\d+$/.test(daysValue) || Number(daysValue) < 1 || Number(daysValue) > 7300) {
    return isEnglish ? 'New expiration interval must be a whole number from 1 to 7300 days.' : '新有效期必须是 1–7300 天之间的整数。'
  }
  return null
}

export function validateCertificateImport(name: string, isEnglish: boolean, existingNames: string[]): string | null {
  const value = name.trim()
  if (!value) return isEnglish ? 'Enter a certificate name.' : '请输入证书名称。'
  if (!/^[A-Za-z0-9._-]+$/.test(value) || value.length > 63) {
    return isEnglish ? 'Certificate name must be 1-63 letters, numbers, dots, underscores or hyphens.' : '证书名称需为 1–63 个字符，仅支持字母、数字、点、下划线和短横线。'
  }
  if (existingNames.some((item) => item.toLowerCase() === value.toLowerCase())) {
    return isEnglish ? 'A certificate with this name already exists.' : '已存在同名证书。'
  }
  return null
}

export function validateCertificateGenerate(form: CertificateGenerateForm, isEnglish: boolean, existingNames: string[]): string | null {
  const name = form.name.trim()
  if (!name) return isEnglish ? 'Enter a certificate name.' : '请输入证书名称。'
  if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 63) {
    return isEnglish ? 'Certificate name must be 1-63 letters, numbers, dots, underscores or hyphens.' : '证书名称需为 1–63 个字符，仅支持字母、数字、点、下划线和短横线。'
  }
  if (existingNames.some((item) => item.toLowerCase() === name.toLowerCase())) {
    return isEnglish ? 'A certificate with this name already exists.' : '已存在同名证书。'
  }
  const commonName = form.commonName.trim()
  if (!commonName) return isEnglish ? 'Enter a common name for the certificate.' : '请输入证书的通用名称。'
  if (commonName.length > 255) return isEnglish ? 'Common name can be up to 255 characters.' : '通用名称最多 255 个字符。'
  if (!/^\d+$/.test(form.days.trim()) || Number(form.days) < 1 || Number(form.days) > 7300) {
    return isEnglish ? 'Certificate validity must be a whole number from 1 to 7300 days.' : '证书有效期必须是 1–7300 天之间的整数。'
  }
  if (form.algorithm === 'RSA' && !['2048', '3072', '4096'].includes(form.bits)) {
    return isEnglish ? 'RSA key size must be 2048, 3072 or 4096 bits.' : 'RSA 密钥长度必须是 2048、3072 或 4096 位。'
  }
  if (form.algorithm === 'ECDSA' && !['256', '384', '521'].includes(form.bits)) {
    return isEnglish ? 'ECDSA key size must be 256, 384 or 521 bits.' : 'ECDSA 密钥长度必须是 256、384 或 521 位。'
  }
  return null
}

export interface CertificateUsageState {
  forwardTrust: boolean
  forwardUntrust: boolean
  trustedRoot: boolean
}

export interface CertificateUsageEditor extends CertificateUsageState {
  row: CertificateRow
}

function usageNode(sslDecrypt: XmlElement | null, tag: string): XmlElement | null {
  return sslDecrypt?.children.find((child) => child.tag === tag) ?? null
}

function usageAlgorithm(row: CertificateRow): 'rsa' | 'ecdsa' {
  const algorithm = row.algorithm.trim().toLowerCase()
  return algorithm === 'ecdsa' || algorithm === 'ec' || algorithm.includes('elliptic') ? 'ecdsa' : 'rsa'
}

export function readCertificateUsage(sslDecrypt: XmlElement | null, row: CertificateRow): CertificateUsageState {
  const trust = usageNode(sslDecrypt, 'forward-trust-certificate')
  const untrust = usageNode(sslDecrypt, 'forward-untrust-certificate')
  const rootMembers = usageNode(sslDecrypt, 'trusted-root-CA')?.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '') ?? []
  return {
    forwardTrust: trust ? trust.children.some((child) => child.tag === usageAlgorithm(row) && child.text?.trim() === row.name) : false,
    forwardUntrust: untrust ? untrust.children.some((child) => child.tag === usageAlgorithm(row) && child.text?.trim() === row.name) : false,
    trustedRoot: rootMembers.includes(row.name)
  }
}

export function usageSummary(usage: CertificateUsageState, isEnglish = true): string {
  return [
    usage.forwardTrust ? (isEnglish ? 'Forward Trust' : '转发信任') : '',
    usage.forwardUntrust ? (isEnglish ? 'Forward Untrust' : '转发不信任') : '',
    usage.trustedRoot ? (isEnglish ? 'Trusted Root CA' : '受信任根 CA') : ''
  ].filter(Boolean).join(' / ')
}

async function setUsageAtContainer(node: XmlElement, tag: string): Promise<void> {
  await unwrap(window.pa.executeRawApi({ action: 'set', xpath: SSL_DECRYPT_XPATH, element: serializeElement(node) }))
}

async function deleteUsageNode(tag: string): Promise<void> {
  await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${SSL_DECRYPT_XPATH}/${tag}` }))
}

export async function saveCertificateUsage(sslDecrypt: XmlElement | null, row: CertificateRow, desired: CertificateUsageState): Promise<void> {
  const algorithm = usageAlgorithm(row)
  for (const [tag, enabled] of [
    ['forward-trust-certificate', desired.forwardTrust],
    ['forward-untrust-certificate', desired.forwardUntrust]
  ] as const) {
    const existing = usageNode(sslDecrypt, tag)
    const node = cloneElement(existing ?? emptyElement(tag))
    const current = node.children.find((child) => child.tag === algorithm)
    if (enabled) {
      node.children = node.children.filter((child) => child.tag !== algorithm)
      const cert = emptyElement(algorithm)
      cert.text = row.name
      node.children.push(cert)
      await setUsageAtContainer(node, tag)
    } else if (current?.text?.trim() === row.name) {
      node.children = node.children.filter((child) => child.tag !== algorithm)
      if (node.children.length === 0) await deleteUsageNode(tag)
      else await setUsageAtContainer(node, tag)
    }
  }
  const existingRoot = usageNode(sslDecrypt, 'trusted-root-CA')
  const members = new Set(existingRoot?.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean) ?? [])
  if (desired.trustedRoot) members.add(row.name)
  else members.delete(row.name)
  if (members.size === 0) {
    if (existingRoot) await deleteUsageNode('trusted-root-CA')
  } else {
    const node = emptyElement('trusted-root-CA')
    for (const member of members) {
      const item = emptyElement('member')
      item.text = member
      node.children.push(item)
    }
    await setUsageAtContainer(node, 'trusted-root-CA')
  }
}

export async function clearCertificateUsageForDelete(row: CertificateRow): Promise<void> {
  let sslDecrypt: XmlElement | null = null
  try {
    const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: SSL_DECRYPT_XPATH }))
    sslDecrypt = parseConfigResponse(result.raw, SSL_STEPS)
  } catch (failure) {
    if (!isMissingNodeError(failure)) throw failure
  }
  const usage = readCertificateUsage(sslDecrypt, row)
  if (!usage.forwardTrust && !usage.forwardUntrust && !usage.trustedRoot) return
  await saveCertificateUsage(sslDecrypt, row, { forwardTrust: false, forwardUntrust: false, trustedRoot: false })
}

export function CertificatesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [sslDecrypt, setSslDecrypt] = useState<XmlElement | null>(null)
  const [usageEditor, setUsageEditor] = useState<CertificateUsageEditor | null>(null)
  const [usageSaving, setUsageSaving] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [form, setForm] = useState<CertificateGenerateForm | null>(null)
  const [generating, setGenerating] = useState(false)
  const [formError, setFormError] = useState('')
  const [transfer, setTransfer] = useState<{ mode: 'import' | 'export'; name: string } | null>(null)
  const [transferring, setTransferring] = useState(false)
  const [transferError, setTransferError] = useState('')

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
        const [result, sslResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE_XPATH })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: SSL_DECRYPT_XPATH })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        setEntries((parseConfigResponse(result.raw, STEPS)?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        setSslDecrypt(parseConfigResponse(sslResult.raw, SSL_STEPS))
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
      .map((entry) => {
        const row = readCertificate(entry)
        return { entry, ...row, usage: readCertificateUsage(sslDecrypt, row) }
      })
      .filter((row) => !needle || [row.name, row.commonName, row.algorithm, row.status, usageSummary(row.usage)].join(' ').toLowerCase().includes(needle))
  }, [entries, query, sslDecrypt])

  const existingNames = useMemo(() => entries.map((entry) => entry.attributes.name ?? ''), [entries])

  const openGenerate = (): void => {
    setForm(defaultCertificateGenerate())
    setFormError('')
  }

  const closeGenerate = (): void => {
    if (generating) return
    setForm(null)
    setFormError('')
  }

  const openImport = (): void => {
    setTransfer({ mode: 'import', name: '' })
    setTransferError('')
  }

  const openExport = (name: string): void => {
    setTransfer({ mode: 'export', name })
    setTransferError('')
  }

  const closeTransfer = (): void => {
    if (transferring) return
    setTransfer(null)
    setTransferError('')
  }

  const runTransfer = async (): Promise<void> => {
    if (!transfer) return
    setTransferError('')
    if (transfer.mode === 'import') {
      const nameError = validateCertificateImport(transfer.name, isEnglish, existingNames)
      if (nameError) {
        setTransferError(nameError)
        return
      }
    }
    setTransferring(true)
    try {
      const request = { category: 'certificate', params: { 'certificate-name': transfer.name.trim(), format: 'pem', 'include-key': 'no' } }
      const response = transfer.mode === 'import'
        ? await unwrap(window.pa.importFile(request))
        : await unwrap(window.pa.exportFile(request))
      if (response.canceled) {
        notify(response.summary, 'info')
        return
      }
      if (transfer.mode === 'import') {
        notify(response.summary, 'success')
        reload()
      } else {
        notify(response.summary, 'success')
      }
      setTransfer(null)
    } catch (transferFailure) {
      setTransferError(`${transfer.mode === 'import' ? (isEnglish ? 'Import failed: ' : '导入失败：') : (isEnglish ? 'Export failed: ' : '导出失败：')}${messageOf(transferFailure)}`)
    } finally {
      setTransferring(false)
    }
  }

  const updateForm = (patch: Partial<CertificateGenerateForm>): void => {
    setForm((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const generate = async (): Promise<void> => {
    if (!form || generating || offline) return
    const validationError = validateCertificateGenerate(form, isEnglish, existingNames)
    if (validationError) {
      setFormError(validationError)
      return
    }
    setGenerating(true)
    setFormError('')
    try {
      await unwrap(window.pa.executeRawApi({ action: 'op', command: buildCertificateGenerateCommand(form) }))
      notify(isEnglish ? `Certificate “${form.name.trim()}” generated (not yet committed).` : `已生成证书“${form.name.trim()}”（尚未提交）。`, 'success')
      setForm(null)
      reload()
    } catch (generateError) {
      setFormError(`${isEnglish ? 'Generate failed: ' : '生成失败：'}${messageOf(generateError)}`)
    } finally {
      setGenerating(false)
    }
  }

  const openUsage = (row: CertificateRow): void => {
    setUsageEditor({ row, ...readCertificateUsage(sslDecrypt, row) })
    setFormError('')
  }

  const saveUsage = async (): Promise<void> => {
    if (!usageEditor || usageSaving || offline) return
    setUsageSaving(true)
    setFormError('')
    try {
      await saveCertificateUsage(sslDecrypt, usageEditor.row, {
        forwardTrust: usageEditor.forwardTrust,
        forwardUntrust: usageEditor.forwardUntrust,
        trustedRoot: usageEditor.trustedRoot
      })
      notify(isEnglish ? `Certificate usage for “${usageEditor.row.name}” saved (not yet committed).` : `已保存证书“${usageEditor.row.name}”的用途（尚未提交）。`, 'success')
      setUsageEditor(null)
      reload()
    } catch (usageError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(usageError)}`)
    } finally {
      setUsageSaving(false)
    }
  }

  const removeCertificate = async (row: CertificateRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Certificate' : '删除证书',
      message: isEnglish ? `Delete certificate “${row.name}”?` : `确定删除证书“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete Certificate' : '删除证书',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Forward Trust, Forward Untrust and Trusted Root CA usage for this certificate is cleared automatically; other references may still block deletion.']
        : ['删除会写入候选配置，提交后生效。', '此证书的转发信任、转发不信任与受信任根 CA 用途会自动解除；其他引用仍可能导致删除失败。'],
      danger: true
    })
    if (!ok) return
    try {
      await clearCertificateUsageForDelete(row)
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE_XPATH}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `Certificate “${row.name}” deleted (not yet committed).` : `已删除证书“${row.name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  return (
    <div className="page cert-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Certificate Management' : '设备 > 证书管理'}
        title={isEnglish ? 'Certificates' : '证书'}
        description={isEnglish ? 'List certificates and generate self-signed certificates for use by portals, gateways and services.' : '查看证书，并生成供门户、网关与服务使用的自签名证书。'}
        actions={<><Button variant="secondary" icon={<Upload size={15} />} onClick={openImport} disabled={offline || loading}>{isEnglish ? 'Import Certificate' : '导入证书'}</Button><Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>{isEnglish ? 'Refresh' : '刷新'}</Button></>}
      />
      <section className="panel">
        <div className="toolbar">
          <SearchInput value={query} onChange={setQuery} placeholder={isEnglish ? 'Search certificates...' : '搜索证书...'} />
          <div className="toolbar-meta"><span>{isEnglish ? `${rows.length} certificate(s)` : `共 ${rows.length} 条`}</span><Button variant="primary" icon={<Plus size={16} />} onClick={openGenerate} disabled={offline || loading}>{isEnglish ? 'Generate Certificate' : '生成证书'}</Button></div>
        </div>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        {loading ? <SkeletonRows rows={5} /> : rows.length === 0 ? (
          <EmptyState icon={<Plus size={26} />} title={isEnglish ? 'No certificates' : '尚无证书'} description={isEnglish ? 'Generate a self-signed certificate to get started.' : '生成自签名证书以开始使用。'} />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Common Name' : '通用名称'}</th><th>{isEnglish ? 'Type' : '类型'}</th><th>{isEnglish ? 'Usage' : '用途'}</th><th>{isEnglish ? 'Status' : '状态'}</th><th>{isEnglish ? 'Expires' : '到期时间'}</th><th>{isEnglish ? 'Actions' : '操作'}</th></tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.name}>
                    <td><strong>{row.name}</strong></td>
                    <td>{row.commonName || '—'}</td>
                    <td>{row.ca ? (isEnglish ? 'Trusted CA' : '受信任 CA') : (isEnglish ? 'Device Certificate' : '设备证书')}</td>
                    <td>{usageSummary(row.usage, isEnglish) || '—'}</td>
                    <td>{row.status}</td>
                    <td>{row.notAfter || '—'}</td>
                    <td className="col-actions"><div className="row-actions">
                      <IconButton label={isEnglish ? `Export ${row.name}` : `导出 ${row.name}`} onClick={() => openExport(row.name)} disabled={offline || loading}><Download size={15} /></IconButton>
                      <IconButton label={isEnglish ? `Configure usage for ${row.name}` : `配置 ${row.name} 的用途`} onClick={() => openUsage(row)} disabled={offline || loading}><ShieldCheck size={15} /></IconButton>
                      <IconButton label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`} tone="danger" onClick={() => void removeCertificate(row)} disabled={offline || loading}><Trash2 size={15} /></IconButton>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <Drawer
        open={usageEditor !== null}
        title={usageEditor ? (isEnglish ? `Certificate Usage — ${usageEditor.row.name}` : `证书用途 — ${usageEditor.row.name}`) : ''}
        description={isEnglish ? 'Select how this certificate is used for SSL forward proxy trust decisions. Changes are written to the candidate configuration and take effect after commit.' : '选择此证书在 SSL 转发代理信任判定中的用途。保存后写入候选配置，提交后生效。'}
        width={620}
        onClose={() => { if (!usageSaving) setUsageEditor(null) }}
        footer={usageEditor ? (
          <div className="cert-footer">
            <Button variant="secondary" onClick={() => setUsageEditor(null)} disabled={usageSaving}>{isEnglish ? 'Cancel' : '取消'}</Button>
            <Button variant="primary" icon={<ShieldCheck size={15} />} loading={usageSaving} disabled={usageSaving || offline} onClick={() => void saveUsage()}>{isEnglish ? 'Save Usage' : '保存用途'}</Button>
          </div>
        ) : undefined}
      >
        {usageEditor ? (
          <div className="cert-editor">
            {!usageEditor.row.ca ? (
              <Notice tone="warning">{isEnglish ? 'Only CA certificates can be used for Forward Trust, Forward Untrust or Trusted Root CA.' : '只有 CA 证书可用于转发信任、转发不信任或受信任根 CA。'}</Notice>
            ) : null}
            <Checkbox checked={usageEditor.forwardTrust} disabled={!usageEditor.row.ca} label={isEnglish ? 'Forward Trust' : '转发信任'} onChange={(event) => setUsageEditor((current) => current ? { ...current, forwardTrust: event.target.checked } : current)} />
            <Checkbox checked={usageEditor.forwardUntrust} disabled={!usageEditor.row.ca} label={isEnglish ? 'Forward Untrust' : '转发不信任'} onChange={(event) => setUsageEditor((current) => current ? { ...current, forwardUntrust: event.target.checked } : current)} />
            <Checkbox checked={usageEditor.trustedRoot} disabled={!usageEditor.row.ca} label={isEnglish ? 'Trusted Root CA' : '受信任根 CA'} onChange={(event) => setUsageEditor((current) => current ? { ...current, trustedRoot: event.target.checked } : current)} />
            <div className="cert-usage-note">{isEnglish ? 'Forward Trust and Forward Untrust use one RSA and one ECDSA certificate slot each. Trusted Root CA accepts multiple certificates.' : '转发信任与转发不信任各自使用一个 RSA 与一个 ECDSA 证书位置；受信任根 CA 可包含多个证书。'}</div>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
          </div>
        ) : null}
      </Drawer>
      <Drawer
        open={form !== null}
        title={isEnglish ? 'Generate Certificate' : '生成证书'}
        description={isEnglish ? 'Generate a self-signed certificate and write it to the candidate configuration. Commit to activate it.' : '生成自签名证书并写入候选配置，提交后生效。'}
        width={680}
        onClose={closeGenerate}
        footer={form ? (
          <div className="cert-footer">
            <Button variant="secondary" onClick={closeGenerate} disabled={generating}>{isEnglish ? 'Cancel' : '取消'}</Button>
            <Button variant="primary" icon={<Plus size={15} />} loading={generating} disabled={generating || offline} onClick={() => void generate()}>{isEnglish ? 'Generate Certificate' : '生成证书'}</Button>
          </div>
        ) : undefined}
      >
        {form ? (
          <div className="cert-editor">
            <div className="form-grid-2">
              <Field label={isEnglish ? 'Certificate Name' : '证书名称'} required hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 63 characters.' : '支持字母、数字、点、下划线和短横线，最多 63 个字符。'}>
                <TextInput value={form.name} maxLength={63} spellCheck={false} autoComplete="off" aria-label={isEnglish ? 'Certificate name' : '证书名称'} onChange={(event) => updateForm({ name: event.target.value })} />
              </Field>
              <Field label={isEnglish ? 'Common Name' : '通用名称'} required hint={isEnglish ? 'Subject common name for the certificate.' : '证书主题通用名称。'}>
                <TextInput value={form.commonName} maxLength={255} spellCheck={false} autoComplete="off" aria-label={isEnglish ? 'Certificate common name' : '证书通用名称'} onChange={(event) => updateForm({ commonName: event.target.value })} />
              </Field>
              <Field label={isEnglish ? 'Key Size' : '密钥长度'}>
                <SelectInput value={form.bits} aria-label={isEnglish ? 'RSA key size' : 'RSA 密钥长度'} onChange={(event) => updateForm({ bits: event.target.value as CertificateGenerateForm['bits'] })}>
                  <option value="2048">2048</option>
                  <option value="3072">3072</option>
                  <option value="4096">4096</option>
                </SelectInput>
              </Field>
              <Field label={isEnglish ? 'Digest' : '摘要算法'}>
                <SelectInput value={form.digest} aria-label={isEnglish ? 'Digest algorithm' : '摘要算法'} onChange={(event) => updateForm({ digest: event.target.value as CertificateGenerateForm['digest'] })}>
                  <option value="sha256">SHA256</option>
                  <option value="sha384">SHA384</option>
                  <option value="sha512">SHA512</option>
                </SelectInput>
              </Field>
              <Field label={isEnglish ? 'Validity (Days)' : '有效期（天）'} hint={isEnglish ? '1–3650 days.' : '范围 1–3650 天。'}>
                <TextInput value={form.days} spellCheck={false} aria-label={isEnglish ? 'Certificate validity days' : '证书有效期（天）'} placeholder="30" onChange={(event) => updateForm({ days: event.target.value })} />
              </Field>
            </div>
            <Checkbox checked={form.ca} label={isEnglish ? 'Certificate Authority (CA)' : '证书颁发机构（CA）'} onChange={(event) => updateForm({ ca: event.target.checked })} />
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
          </div>
        ) : null}
      </Drawer>
      <Drawer
        open={transfer !== null}
        title={transfer?.mode === 'import' ? (isEnglish ? 'Import Certificate' : '导入证书') : (isEnglish ? 'Export Certificate' : '导出证书')}
        description={transfer?.mode === 'import' ? (isEnglish ? 'Select a PEM certificate file and import it into the candidate configuration. Commit to activate it.' : '选择 PEM 证书文件并导入候选配置，提交后生效。') : (isEnglish ? 'Save the certificate as a PEM file. The private key is not included.' : '将证书保存为 PEM 文件；不包含私钥。')}
        width={620}
        onClose={closeTransfer}
        footer={transfer ? (
          <div className="cert-footer">
            <Button variant="secondary" onClick={closeTransfer} disabled={transferring}>{isEnglish ? 'Cancel' : '取消'}</Button>
            <Button variant="primary" icon={transfer.mode === 'import' ? <Upload size={15} /> : <Download size={15} />} loading={transferring} disabled={transferring || offline} onClick={() => void runTransfer()}>{transfer.mode === 'import' ? (isEnglish ? 'Choose File and Import' : '选择文件并导入') : (isEnglish ? 'Choose Location and Export' : '选择位置并导出')}</Button>
          </div>
        ) : undefined}
      >
        {transfer ? (
          <div className="cert-editor">
            <div className="form-grid-2">
              {transfer.mode === 'import' ? (
                <Field label={isEnglish ? 'Certificate Name' : '证书名称'} required hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 63 characters.' : '支持字母、数字、点、下划线和短横线，最多 63 个字符。'}>
                  <TextInput value={transfer.name} maxLength={63} spellCheck={false} autoComplete="off" aria-label={isEnglish ? 'Imported certificate name' : '导入证书名称'} onChange={(event) => setTransfer((current) => current ? { ...current, name: event.target.value } : current)} />
                </Field>
              ) : (
                <Field label={isEnglish ? 'Certificate' : '证书'}>
                  <TextInput value={transfer.name} readOnly spellCheck={false} aria-label={isEnglish ? 'Exported certificate name' : '导出证书名称'} />
                </Field>
              )}
              <Field label={isEnglish ? 'Format' : '格式'}>
                <SelectInput value="pem" aria-label={isEnglish ? 'Certificate format' : '证书格式'} onChange={() => undefined}>
                  <option value="pem">PEM</option>
                </SelectInput>
              </Field>
            </div>
            <div className="cert-usage-note">{transfer.mode === 'import' ? (isEnglish ? 'The file picker opens next. Only a certificate file is imported; the private key is not included.' : '下一步将打开文件选择器。仅导入证书文件，不包含私钥。') : (isEnglish ? 'The save dialog opens next. The exported file contains the certificate only.' : '下一步将打开保存对话框。导出文件仅包含证书。')}</div>
            {transferError ? <Notice tone="danger">{transferError}</Notice> : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
