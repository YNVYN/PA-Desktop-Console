import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Ban,
  CircleMinus,
  CirclePlus,
  Download,
  Layers,
  RotateCcw,
  ShieldCheck,
  Upload
} from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  emptyElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import {
  buildCertificateGenerateCommand,
  buildCertificateRenewCommand,
  buildCertificateRevokeCommand,
  clearCertificateUsageForDelete,
  defaultCertificateGenerate,
  readCertificate,
  readCertificateUsage,
  readTrustedCaCertificate,
  saveCertificateUsage,
  usageSummary,
  validateCertificateGenerate,
  validateCertificateImport,
  validateCertificateRenewDays,
  type CertificateAttributeKind,
  type CertificateGenerateForm,
  type CertificateRow,
  type CertificateUsageEditor,
  type CertificateUsageState,
  type TrustedCaRow
} from './CertificatesPage'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwPageTabs,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'
import './ClassicCertificatesPage.css'

const BASE = '/config/shared/certificate'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'certificate' }]
const SSL_DECRYPT_XPATH = '/config/shared/ssl-decrypt'
const SSL_STEPS: PathStep[] = [{ key: 'shared' }, { key: 'ssl-decrypt' }]
const PREDEFINED_CERT_XPATH = '/config/predefined/certificate'
const PREDEFINED_CERT_STEPS: PathStep[] = [{ key: 'predefined' }, { key: 'certificate' }]
const PREDEFINED_CA_XPATH = '/config/predefined/trusted-root-ca'
const PREDEFINED_CA_STEPS: PathStep[] = [{ key: 'predefined' }, { key: 'trusted-root-ca' }]

type CertTab = 'device' | 'trusted'
type TransferFormat = 'pem' | 'pkcs12' | 'tar'

interface Row extends CertificateRow {
  key: string
  entry: XmlElement
  usage: CertificateUsageState
}

interface TrustedRow extends TrustedCaRow {
  key: string
}

type InfoTarget =
  | { kind: 'device'; row: Row }
  | { kind: 'trusted'; row: TrustedRow }

const ATTRIBUTE_OPTIONS: Array<{ kind: CertificateAttributeKind; en: string; zh: string }> = [
  { kind: 'C', en: 'Country (C)', zh: '国家（C）' },
  { kind: 'ST', en: 'State (ST)', zh: '州/省（ST）' },
  { kind: 'L', en: 'Locality (L)', zh: '城市（L）' },
  { kind: 'O', en: 'Organization (O)', zh: '组织（O）' },
  { kind: 'OU', en: 'Department (OU)', zh: '部门（OU）' },
  { kind: 'EMAIL', en: 'Email (emailAddress)', zh: '电子邮件（emailAddress）' },
  { kind: 'ALT_EMAIL', en: 'Alt Email (SAN email)', zh: '备用电子邮件（SAN email）' },
  { kind: 'DNS', en: 'Host Name (SAN DNS)', zh: '主机名（SAN DNS）' },
  { kind: 'IP', en: 'IP Address (SAN IP)', zh: 'IP 地址（SAN IP）' }
]

const TRANSFER_FORMATS: Array<{ value: TransferFormat; en: string; zh: string }> = [
  { value: 'pem', en: 'Base64 Encoded Certificate (PEM)', zh: 'Base64 编码证书（PEM）' },
  { value: 'pkcs12', en: 'Encrypted Private Key and Certificate (PKCS12)', zh: '加密私钥与证书（PKCS12）' },
  { value: 'tar', en: 'Multiple Certificates (.tar)', zh: '多个证书（.tar）' }
]

function entryList(raw: string, steps: PathStep[]): XmlElement[] {
  return (parseConfigResponse(raw, steps)?.children ?? []).filter(
    (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
  )
}

function currentExcludedNames(sslDecrypt: XmlElement | null): Set<string> {
  const node = sslDecrypt?.children.find((child) => child.tag === 'root-ca-exclude-list')
  return new Set(
    (node?.children ?? [])
      .filter((child) => child.tag === 'member')
      .map((child) => child.text?.trim() ?? '')
      .filter(Boolean)
  )
}

function statusLabel(status: string, isEnglish: boolean): string {
  const normalized = status.trim().toLowerCase()
  if (normalized === 'valid' || normalized === 'v') return isEnglish ? 'valid' : '有效'
  if (normalized === 'revoked' || normalized === 'r') return isEnglish ? 'revoked' : '已吊销'
  if (normalized === 'disabled' || normalized === 'd') return isEnglish ? 'disabled' : '已禁用'
  if (normalized === 'expired' || normalized === 'e') return isEnglish ? 'expired' : '已过期'
  if (normalized === 'disabled-template' || normalized === 'dt') return isEnglish ? 'disabled (template)' : '已禁用（模板）'
  return status || '—'
}

function isRevoked(row: CertificateRow): boolean {
  const status = row.status.trim().toLowerCase()
  return status === 'revoked' || status === 'r'
}

function canRevokeRow(row: CertificateRow): boolean {
  return row.readonly !== true && !row.ca && !isRevoked(row)
}

function canRenewRow(row: CertificateRow): boolean {
  return row.readonly !== true && !isRevoked(row)
}

function downloadCsv(filename: string, header: string[], lines: string[]): void {
  const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

export function ClassicCertificatesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [predefinedEntries, setPredefinedEntries] = useState<XmlElement[]>([])
  const [trustedEntries, setTrustedEntries] = useState<XmlElement[]>([])
  const [sslDecrypt, setSslDecrypt] = useState<XmlElement | null>(null)
  const [usageEditor, setUsageEditor] = useState<CertificateUsageEditor | null>(null)
  const [usageSaving, setUsageSaving] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [activeTab, setActiveTab] = useState<CertTab>('device')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [info, setInfo] = useState<InfoTarget | null>(null)
  const [form, setForm] = useState<CertificateGenerateForm | null>(null)
  const [generating, setGenerating] = useState(false)
  const [formError, setFormError] = useState('')
  const [renewRow, setRenewRow] = useState<Row | null>(null)
  const [renewDays, setRenewDays] = useState('365')
  const [renewing, setRenewing] = useState(false)
  const [renewError, setRenewError] = useState('')
  const [transfer, setTransfer] = useState<{ mode: 'import' | 'export'; name: string; format: TransferFormat } | null>(null)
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
        const [result, sslResult, predefinedResult, trustedResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: SSL_DECRYPT_XPATH })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: PREDEFINED_CERT_XPATH })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: PREDEFINED_CA_XPATH })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        setEntries(entryList(result.raw, STEPS))
        setSslDecrypt(parseConfigResponse(sslResult.raw, SSL_STEPS))
        setPredefinedEntries(entryList(predefinedResult.raw, PREDEFINED_CERT_STEPS))
        setTrustedEntries(entryList(trustedResult.raw, PREDEFINED_CA_STEPS))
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

  const deviceRows = useMemo<Row[]>(() => {
    const issuerSubjects = new Map<string, string>()
    for (const entry of [...entries, ...predefinedEntries]) {
      const hash = entry.children.find((child) => child.tag === 'subject-hash')?.text?.trim()
      const subject = entry.children.find((child) => child.tag === 'subject-int')?.text?.trim()
      if (hash && subject) issuerSubjects.set(hash, subject)
    }
    const fromEntry = (entry: XmlElement, readonly: boolean): Row => {
      const cert = readCertificate(entry, { readonly })
      const issuer = issuerSubjects.get(cert.issuer) ?? cert.issuer
      const merged = { ...cert, issuer, readonly }
      return {
        ...merged,
        key: merged.name,
        entry,
        usage: readCertificateUsage(sslDecrypt, merged)
      }
    }
    return [
      ...entries.map((entry) => fromEntry(entry, false)),
      ...predefinedEntries.map((entry) => fromEntry(entry, true))
    ].sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
  }, [entries, predefinedEntries, sslDecrypt])

  const excludedNames = useMemo(() => currentExcludedNames(sslDecrypt), [sslDecrypt])
  const trustedRows = useMemo<TrustedRow[]>(
    () => trustedEntries
      .map((entry) => ({ ...readTrustedCaCertificate(entry, excludedNames), key: entry.attributes.name ?? '' }))
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true })),
    [trustedEntries, excludedNames]
  )

  const filteredDeviceRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return deviceRows.filter((row) => !needle || [
      row.name,
      row.commonName,
      row.subject,
      row.issuer,
      row.algorithm,
      row.status,
      row.cloudSecretName,
      usageSummary(row.usage, isEnglish)
    ].join(' ').toLowerCase().includes(needle))
  }, [deviceRows, query, isEnglish])

  const filteredTrustedRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return trustedRows.filter((row) => !needle || [
      row.name,
      row.subject,
      row.issuer,
      row.status
    ].join(' ').toLowerCase().includes(needle))
  }, [trustedRows, query])

  const selectedDeviceRows = useMemo(
    () => deviceRows.filter((row) => selectedKeys.includes(row.key)),
    [deviceRows, selectedKeys]
  )
  const selectedTrustedRows = useMemo(
    () => trustedRows.filter((row) => selectedKeys.includes(row.key)),
    [trustedRows, selectedKeys]
  )
  const deviceSelectionEditable = selectedDeviceRows.length > 0 && selectedDeviceRows.every((row) => row.readonly !== true)
  const singleDeviceRow = selectedDeviceRows.length === 1 ? selectedDeviceRows[0] : null
  const singleTrustedRow = selectedTrustedRows.length === 1 ? selectedTrustedRows[0] : null
  const caNames = useMemo(
    () => [...new Set(deviceRows.filter((row) => row.ca).map((row) => row.name))],
    [deviceRows]
  )

  const selectTab = (tab: CertTab): void => {
    setActiveTab(tab)
    setSelectedKeys([])
  }

  const openGenerate = (): void => {
    setForm(defaultCertificateGenerate())
    setFormError('')
  }

  const closeGenerate = (): void => {
    if (generating) return
    setForm(null)
    setFormError('')
  }

  const updateForm = (patch: Partial<CertificateGenerateForm>): void => {
    setForm((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const addAttribute = (): void => {
    if (!form) return
    updateForm({ attributes: [...form.attributes, { kind: 'C', value: '' }] })
  }

  const updateAttribute = (index: number, patch: Partial<{ kind: CertificateAttributeKind; value: string }>): void => {
    if (!form) return
    updateForm({
      attributes: form.attributes.map((attribute, itemIndex) => itemIndex === index ? { ...attribute, ...patch } : attribute)
    })
  }

  const removeAttribute = (index: number): void => {
    if (!form) return
    updateForm({ attributes: form.attributes.filter((_, itemIndex) => itemIndex !== index) })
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

  const openImport = (): void => {
    setTransfer({ mode: 'import', name: '', format: 'pem' })
    setTransferError('')
  }

  const openExport = (name: string): void => {
    setTransfer({ mode: 'export', name, format: 'pem' })
    setTransferError('')
  }

  const closeTransfer = (): void => {
    if (transferring) return
    setTransfer(null)
    setTransferError('')
  }

  const runTransfer = async (): Promise<void> => {
    if (!transfer || offline) return
    setTransferError('')
    if (transfer.mode === 'import') {
      const nameError = validateCertificateImport(transfer.name, isEnglish, deviceRows.map((row) => row.name))
      if (nameError) {
        setTransferError(nameError)
        return
      }
    }
    setTransferring(true)
    try {
      const request = {
        category: 'certificate',
        params: { 'certificate-name': transfer.name.trim(), format: transfer.format, 'include-key': 'no' }
      }
      const response = transfer.mode === 'import'
        ? await unwrap(window.pa.importFile(request))
        : await unwrap(window.pa.exportFile(request))
      if (response.canceled) {
        notify(response.summary, 'info')
        return
      }
      notify(response.summary, 'success')
      if (transfer.mode === 'import') {
        setSelectedKeys([])
        reload()
      }
      setTransfer(null)
    } catch (transferFailure) {
      setTransferError(`${transfer.mode === 'import' ? (isEnglish ? 'Import failed: ' : '导入失败：') : (isEnglish ? 'Export failed: ' : '导出失败：')}${messageOf(transferFailure)}`)
    } finally {
      setTransferring(false)
    }
  }

  const generate = async (): Promise<void> => {
    if (!form || generating || offline) return
    const validationError = validateCertificateGenerate(form, isEnglish, deviceRows.map((row) => row.name))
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
      setSelectedKeys([])
      reload()
    } catch (generateError) {
      setFormError(`${isEnglish ? 'Generate failed: ' : '生成失败：'}${messageOf(generateError)}`)
    } finally {
      setGenerating(false)
    }
  }

  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedDeviceRows.length === 0) return
    if (!deviceSelectionEditable) {
      notify(isEnglish ? 'Predefined device certificates cannot be deleted.' : '预定义设备证书不能删除。', 'error')
      return
    }
    const ok = await confirm({
      title: isEnglish ? 'Delete Certificate' : '删除证书',
      message: selectedDeviceRows.length === 1
        ? (isEnglish ? `Delete certificate “${selectedDeviceRows[0].name}”?` : `确定删除证书“${selectedDeviceRows[0].name}”吗？`)
        : (isEnglish ? `Delete ${selectedDeviceRows.length} selected certificates?` : `确定删除选中的 ${selectedDeviceRows.length} 个证书吗？`),
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Forward Trust, Forward Untrust and Trusted Root CA usage for selected certificates is cleared automatically; other references may still block deletion.']
        : ['删除会写入候选配置，提交后生效。', '选中证书的转发信任、转发不信任与受信任根 CA 用途会自动解除；其他引用仍可能导致删除失败。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedDeviceRows) {
        await clearCertificateUsageForDelete(row)
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedDeviceRows.length} certificate(s) deleted (not yet committed).` : `已删除 ${selectedDeviceRows.length} 个证书（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const revokeRow = async (row: Row): Promise<void> => {
    if (offline || !canRevokeRow(row)) return
    const ok = await confirm({
      title: isEnglish ? 'Revoke Certificate' : '吊销证书',
      message: isEnglish ? `Revoke certificate “${row.name}”?` : `确定吊销证书“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Revoke' : '吊销',
      details: isEnglish
        ? ['Revocation is an operational action and cannot be undone by committing configuration.']
        : ['吊销属于运行操作，无法通过提交配置撤销。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'op', command: buildCertificateRevokeCommand(row.name) }))
      notify(isEnglish ? `Certificate “${row.name}” revoked successfully.` : `证书“${row.name}”已吊销。`, 'success')
      if (info?.kind === 'device' && info.row.name === row.name) setInfo(null)
      setSelectedKeys([])
      reload()
    } catch (revokeError) {
      notify(`${isEnglish ? 'Revoke failed: ' : '吊销失败：'}${messageOf(revokeError)}`, 'error')
    }
  }

  const closeRenew = (): void => {
    if (renewing) return
    setRenewRow(null)
    setRenewError('')
  }

  const openRenew = (row: Row): void => {
    setRenewRow(row)
    setRenewDays('365')
    setRenewError('')
  }

  const saveRenew = async (): Promise<void> => {
    if (!renewRow || renewing || offline) return
    const validationError = validateCertificateRenewDays(renewDays, isEnglish)
    if (validationError) {
      setRenewError(validationError)
      return
    }
    setRenewing(true)
    setRenewError('')
    try {
      await unwrap(window.pa.executeRawApi({ action: 'op', command: buildCertificateRenewCommand(renewRow.name, renewDays) }))
      notify(isEnglish ? `Certificate “${renewRow.name}” renewed (not yet committed).` : `已续期证书“${renewRow.name}”（尚未提交）。`, 'success')
      setRenewRow(null)
      setSelectedKeys([])
      reload()
    } catch (renewFailure) {
      setRenewError(`${isEnglish ? 'Renew failed: ' : '续期失败：'}${messageOf(renewFailure)}`)
    } finally {
      setRenewing(false)
    }
  }

  const setTrustedDisabled = async (disable: boolean): Promise<void> => {
    if (offline || selectedTrustedRows.length === 0) return
    const names = selectedTrustedRows.map((row) => row.name)
    const title = disable ? (isEnglish ? 'Disable Trusted CA' : '禁用受信任 CA') : (isEnglish ? 'Enable Trusted CA' : '启用受信任 CA')
    const ok = await confirm({
      title,
      message: disable
        ? (isEnglish ? `Disable ${names.length} selected trusted CA certificate(s)?` : `确定禁用选中的 ${names.length} 个受信任 CA 证书吗？`)
        : (isEnglish ? `Enable ${names.length} selected trusted CA certificate(s)?` : `确定启用选中的 ${names.length} 个受信任 CA 证书吗？`),
      confirmLabel: disable ? (isEnglish ? 'Disable' : '禁用') : (isEnglish ? 'Enable' : '启用'),
      details: disable
        ? [isEnglish ? 'The selected CAs are added to the shared ssl-decrypt root CA exclusion list.' : '选中 CA 会加入共享 ssl-decrypt 根 CA 排除列表。']
        : [isEnglish ? 'The selected CAs are removed from the shared ssl-decrypt root CA exclusion list.' : '选中 CA 会从共享 ssl-decrypt 根 CA 排除列表移除。'],
      danger: disable
    })
    if (!ok) return
    try {
      const existing = currentExcludedNames(sslDecrypt)
      const next = disable
        ? [...new Set([...existing, ...names])]
        : [...existing].filter((name) => !names.includes(name))
      if (next.length === 0) {
        if (sslDecrypt?.children.some((child) => child.tag === 'root-ca-exclude-list')) {
          await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${SSL_DECRYPT_XPATH}/root-ca-exclude-list` }))
        }
      } else {
        const node = emptyElement('root-ca-exclude-list')
        for (const name of next) {
          const member = emptyElement('member')
          member.text = name
          node.children.push(member)
        }
        await unwrap(window.pa.executeRawApi({
          action: 'set',
          xpath: SSL_DECRYPT_XPATH,
          element: serializeElement(node)
        }))
      }
      notify(
        disable
          ? (isEnglish ? `${names.length} trusted CA certificate(s) disabled.` : `已禁用 ${names.length} 个受信任 CA 证书。`)
          : (isEnglish ? `${names.length} trusted CA certificate(s) enabled.` : `已启用 ${names.length} 个受信任 CA 证书。`),
        'success'
      )
      setSelectedKeys([])
      reload()
    } catch (exclusionError) {
      notify(`${isEnglish ? 'Update failed: ' : '更新失败：'}${messageOf(exclusionError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    if (activeTab === 'trusted') {
      const header = isEnglish ? ['Name', 'Subject', 'Issuer', 'Expires', 'Status'] : ['名称', '主题', '颁发者', '到期时间', '状态']
      const lines = filteredTrustedRows.map((row) => [
        row.name,
        row.subject,
        row.issuer,
        row.notAfter,
        statusLabel(row.status, isEnglish)
      ].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
      downloadCsv('trusted-certificate-authorities.csv', header, lines)
      return
    }
    const header = isEnglish
      ? ['Name', 'Subject', 'Issuer', 'CA', 'Key', 'Expires', 'Status', 'Algorithm', 'Usage', 'Cloud Secret Name']
      : ['名称', '主题', '颁发者', 'CA', '密钥', '到期时间', '状态', '算法', '用途', '云密钥名称']
    const lines = filteredDeviceRows.map((row) => [
      row.name,
      row.subject,
      row.issuer,
      row.ca ? 'yes' : 'no',
      row.hasKey ? 'yes' : 'no',
      row.notAfter,
      statusLabel(row.status, isEnglish),
      row.algorithm,
      usageSummary(row.usage, isEnglish),
      row.cloudSecretName
    ].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    downloadCsv('certificates.csv', header, lines)
  }

  const deviceColumns = useMemo(
    () => [
      {
        key: 'name',
        label: isEnglish ? 'NAME' : '名称',
        width: 150,
        render: (row: Row) => (
          <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); setInfo({ kind: 'device', row }) }}>
            {row.name}
          </button>
        )
      },
      { key: 'subject', label: isEnglish ? 'SUBJECT' : '主题', width: 200, render: (row: Row) => <span title={row.subject}>{row.subject || '—'}</span> },
      { key: 'issuer', label: isEnglish ? 'ISSUER' : '颁发者', width: 200, render: (row: Row) => <span title={row.issuer}>{row.issuer || '—'}</span> },
      {
        key: 'ca',
        label: 'CA',
        width: 42,
        render: (row: Row) => <input type="checkbox" checked={row.ca} disabled readOnly aria-label={isEnglish ? 'Certificate Authority' : '证书颁发机构'} />
      },
      {
        key: 'key',
        label: isEnglish ? 'KEY' : '密钥',
        width: 46,
        render: (row: Row) => <input type="checkbox" checked={row.hasKey} disabled readOnly aria-label={isEnglish ? 'Private key present' : '存在私钥'} />
      },
      { key: 'expires', label: isEnglish ? 'EXPIRES' : '到期时间', width: 150, render: (row: Row) => row.notAfter || '—' },
      {
        key: 'status',
        label: isEnglish ? 'STATUS' : '状态',
        width: 80,
        render: (row: Row) => <span className={`cwui-cert-status cwui-cert-status-${row.status.trim().toLowerCase()}`}>{statusLabel(row.status, isEnglish)}</span>
      },
      { key: 'algorithm', label: isEnglish ? 'ALGORITHM' : '算法', width: 130, render: (row: Row) => row.algorithm || '—' },
      {
        key: 'usage',
        label: isEnglish ? 'USAGE' : '用途',
        width: 110,
        render: (row: Row) => {
          const summary = usageSummary(row.usage, isEnglish)
          if (row.ca) {
            return (
              <button type="button" className="cwui-link" title={isEnglish ? 'Edit certificate usage' : '编辑证书用途'} onClick={(event) => { event.stopPropagation(); setFormError(''); setUsageEditor({ row, ...readCertificateUsage(sslDecrypt, row) }) }}>
                {summary || '—'}
              </button>
            )
          }
          return <span>{summary || ''}</span>
        }
      },
      { key: 'cloud', label: isEnglish ? 'CLOUD SECRET NAME' : '云密钥名称', width: 110, render: (row: Row) => row.cloudSecretName || '' }
    ],
    [isEnglish, sslDecrypt]
  )

  const trustedColumns = useMemo(
    () => [
      {
        key: 'name',
        label: isEnglish ? 'NAME' : '名称',
        width: 230,
        render: (row: TrustedRow) => (
          <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); setInfo({ kind: 'trusted', row }) }}>
            {row.name}
          </button>
        )
      },
      { key: 'subject', label: isEnglish ? 'SUBJECT' : '主题', width: 360, render: (row: TrustedRow) => <span title={row.subject}>{row.subject || '—'}</span> },
      { key: 'issuer', label: isEnglish ? 'ISSUER' : '颁发者', width: 360, render: (row: TrustedRow) => <span title={row.issuer}>{row.issuer || '—'}</span> },
      { key: 'expires', label: isEnglish ? 'EXPIRES' : '到期时间', width: 150, render: (row: TrustedRow) => row.notAfter || '—' },
      {
        key: 'status',
        label: isEnglish ? 'STATUS' : '状态',
        width: 90,
        render: (row: TrustedRow) => <span className={`cwui-cert-status cwui-cert-status-${row.status}`}>{statusLabel(row.status, isEnglish)}</span>
      }
    ],
    [isEnglish]
  )

  const deviceActions = [
    {
      key: 'delete',
      label: isEnglish ? 'Delete' : '删除',
      icon: <CircleMinus size={14} />,
      onClick: () => void deleteSelected(),
      disabled: offline || !deviceSelectionEditable
    },
    {
      key: 'revoke',
      label: isEnglish ? 'Revoke' : '吊销',
      icon: <Ban size={14} />,
      onClick: () => { if (singleDeviceRow) void revokeRow(singleDeviceRow) },
      disabled: offline || !singleDeviceRow || !canRevokeRow(singleDeviceRow)
    },
    {
      key: 'renew',
      label: isEnglish ? 'Renew' : '续期',
      icon: <RotateCcw size={14} />,
      onClick: () => { if (singleDeviceRow) openRenew(singleDeviceRow) },
      disabled: offline || !singleDeviceRow || !canRenewRow(singleDeviceRow)
    },
    { key: 'import', label: isEnglish ? 'Import' : '导入', icon: <Upload size={14} />, onClick: openImport, disabled: offline },
    { key: 'generate', label: isEnglish ? 'Generate' : '生成', icon: <CirclePlus size={14} />, onClick: openGenerate, disabled: offline },
    {
      key: 'export',
      label: isEnglish ? 'Export Certificate' : '导出证书',
      icon: <Download size={14} />,
      onClick: () => { if (singleDeviceRow) openExport(singleDeviceRow.name) },
      disabled: offline || !singleDeviceRow
    },
    {
      key: 'import-ha',
      label: isEnglish ? 'Import HA Key' : '导入 HA 密钥',
      icon: <Upload size={14} />,
      onClick: () => notify(isEnglish ? 'Import HA Key is handled by the device Web UI.' : '导入 HA 密钥请在设备原版 Web UI 中执行。', 'info')
    },
    {
      key: 'export-ha',
      label: isEnglish ? 'Export HA Key' : '导出 HA 密钥',
      icon: <Download size={14} />,
      onClick: () => notify(isEnglish ? 'Export HA Key is handled by the device Web UI.' : '导出 HA 密钥请在设备原版 Web UI 中执行。', 'info')
    },
    { key: 'csv', label: 'PDF/CSV', icon: <Layers size={14} />, onClick: exportCsv }
  ]

  const trustedActions = [
    {
      key: 'enable',
      label: isEnglish ? 'Enable' : '启用',
      icon: <ShieldCheck size={14} />,
      onClick: () => void setTrustedDisabled(false),
      disabled: offline || selectedTrustedRows.length === 0 || selectedTrustedRows.some((row) => row.status !== 'disabled')
    },
    {
      key: 'disable',
      label: isEnglish ? 'Disable' : '禁用',
      icon: <Ban size={14} />,
      onClick: () => void setTrustedDisabled(true),
      disabled: offline || selectedTrustedRows.length === 0 || selectedTrustedRows.some((row) => row.status === 'disabled')
    },
    {
      key: 'export',
      label: isEnglish ? 'Export Certificate' : '导出证书',
      icon: <Download size={14} />,
      onClick: () => { if (singleTrustedRow) openExport(singleTrustedRow.name) },
      disabled: offline || !singleTrustedRow
    },
    { key: 'csv', label: 'PDF/CSV', icon: <Layers size={14} />, onClick: exportCsv }
  ]

  const generateDialog = form ? (
    <CwDialog
      title={isEnglish ? 'Generate Certificate' : '生成证书'}
      isEnglish={isEnglish}
      onCancel={closeGenerate}
      onConfirm={() => void generate()}
      confirmDisabled={generating}
      confirmLabel={isEnglish ? 'Generate' : '生成'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      width={400}
      className="cwui-cert-generate-dialog"
    >
      <CwFormRow label={isEnglish ? 'Certificate Type' : '证书类型'}>
        <label className="cwui-check"><input type="radio" checked readOnly disabled /><span>{isEnglish ? 'Local' : '本地'}</span></label>
        <label className="cwui-check" title={isEnglish ? 'SCEP generation is not available in this client.' : '此客户端暂不支持 SCEP 生成。'}><input type="radio" disabled /><span>SCEP</span></label>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Certificate Name' : '证书名称'}>
        <input id="cw-cert-name" className="cwui-input" value={form.name} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateForm({ name: event.target.value })} />
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Common Name' : '通用名称'}>
        <input id="cw-cert-common" className="cwui-input" value={form.commonName} maxLength={255} spellCheck={false} autoComplete="off" onChange={(event) => updateForm({ commonName: event.target.value })} />
      </CwFormRow>
      <div className="cwui-form-note">{isEnglish ? 'IP or FQDN to appear on the certificate' : '证书中显示的 IP 或 FQDN'}</div>
      <CwFormRow label={isEnglish ? 'Signed By' : '签发者'}>
        <select id="cw-cert-signed-by" className="cwui-select" value={form.signedBy} onChange={(event) => updateForm({ signedBy: event.target.value })}>
          <option value="">{isEnglish ? 'Self' : '自签名'}</option>
          {caNames.map((name) => <option key={name} value={name}>{name}</option>)}
          <option value="external">{isEnglish ? 'External Authority (CSR)' : '外部证书颁发机构（CSR）'}</option>
        </select>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Certificate Authority' : '证书颁发机构'}>
        <label className="cwui-check"><input id="cw-cert-ca" type="checkbox" checked={form.ca} onChange={(event) => updateForm({ ca: event.target.checked })} /><span>{isEnglish ? 'Certificate Authority (CA)' : '证书颁发机构（CA）'}</span></label>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Block Private Key Export' : '阻止导出私钥'}>
        <label className="cwui-check"><input id="cw-cert-block-key" type="checkbox" checked={form.blockPrivateKey} onChange={(event) => updateForm({ blockPrivateKey: event.target.checked })} /><span>{isEnglish ? 'Permanently block private key export for this certificate' : '永久阻止导出此证书的私钥'}</span></label>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'OCSP Responder' : 'OCSP 响应者'}>
        <input id="cw-cert-ocsp" className="cwui-input" value={form.ocspResponder} maxLength={255} spellCheck={false} autoComplete="off" onChange={(event) => updateForm({ ocspResponder: event.target.value })} />
      </CwFormRow>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Cryptographic Settings' : '加密设置'}</legend>
        <CwFormRow label={isEnglish ? 'Algorithm' : '算法'}>
          <select id="cw-cert-algorithm" className="cwui-select" value={form.algorithm} onChange={(event) => {
            const algorithm = event.target.value as CertificateGenerateForm['algorithm']
            updateForm({ algorithm, bits: algorithm === 'RSA' ? '2048' : '256' })
          }}>
            <option value="RSA">RSA</option>
            <option value="ECDSA">{isEnglish ? 'Elliptic Curve DSA' : '椭圆曲线 DSA'}</option>
          </select>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Number of Bits' : '位数'}>
          <select id="cw-cert-bits" className="cwui-select" value={form.bits} onChange={(event) => updateForm({ bits: event.target.value as CertificateGenerateForm['bits'] })}>
            {form.algorithm === 'RSA'
              ? ['2048', '3072', '4096'].map((bits) => <option key={bits} value={bits}>{bits}</option>)
              : ['256', '384', '521'].map((bits) => <option key={bits} value={bits}>{bits}</option>)}
          </select>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Digest' : '摘要算法'}>
          <select id="cw-cert-digest" className="cwui-select" value={form.digest} onChange={(event) => updateForm({ digest: event.target.value as CertificateGenerateForm['digest'] })}>
            <option value="sha256">SHA256</option>
            <option value="sha384">SHA384</option>
            <option value="sha512">SHA512</option>
          </select>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Expiration (days)' : '有效期（天）'}>
          <input id="cw-cert-days" className="cwui-input" value={form.days} spellCheck={false} maxLength={4} placeholder="30" onChange={(event) => updateForm({ days: event.target.value.replace(/[^\d]/g, '') })} />
        </CwFormRow>
      </fieldset>
      <fieldset className="cwui-fieldset">
        <legend>{isEnglish ? 'Certificate Attributes' : '证书属性'}</legend>
        <table className="cwui-cert-attr-grid">
          <thead><tr><th>{isEnglish ? 'TYPE' : '类型'}</th><th>{isEnglish ? 'VALUE' : '值'}</th><th /></tr></thead>
          <tbody>
            {form.attributes.length === 0 ? (
              <tr><td colSpan={3} className="cwui-cert-attr-empty">{isEnglish ? 'No attributes added.' : '尚未添加属性。'}</td></tr>
            ) : form.attributes.map((attribute, index) => (
              <tr key={`cert-attr-${index}`}>
                <td>
                  <select id={`cw-cert-attr-kind-${index}`} className="cwui-select" value={attribute.kind} onChange={(event) => updateAttribute(index, { kind: event.target.value as CertificateAttributeKind })}>
                    {ATTRIBUTE_OPTIONS.map((option) => <option key={option.kind} value={option.kind}>{isEnglish ? option.en : option.zh}</option>)}
                  </select>
                </td>
                <td>
                  <input id={`cw-cert-attr-value-${index}`} className="cwui-input" value={attribute.value} spellCheck={false} onChange={(event) => updateAttribute(index, { value: event.target.value })} />
                </td>
                <td className="cwui-cert-attr-remove">
                  <button type="button" className="cwui-btn" onClick={() => removeAttribute(index)}>{isEnglish ? 'Delete' : '删除'}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div>
          <button type="button" className="cwui-btn" onClick={addAttribute}>{isEnglish ? 'Add' : '添加'}</button>
        </div>
      </fieldset>
      {formError ? <div className="cwui-form-error">{formError}</div> : null}
    </CwDialog>
  ) : null

  const recertUsageDialog = usageEditor ? (
    <CwDialog
      title={isEnglish ? `Certificate Usage — ${usageEditor.row.name}` : `证书用途 — ${usageEditor.row.name}`}
      isEnglish={isEnglish}
      onCancel={() => { if (!usageSaving) setUsageEditor(null) }}
      onConfirm={() => void saveUsage()}
      confirmDisabled={usageSaving}
      confirmLabel={isEnglish ? 'Save Usage' : '保存用途'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      width={560}
    >
      {!usageEditor.row.ca ? <div className="cwui-acl-help">{isEnglish ? 'Only CA certificates can be used for Forward Trust, Forward Untrust or Trusted Root CA.' : '只有 CA 证书可用于转发信任、转发不信任或受信任根 CA。'}</div> : null}
      <CwFormRow label="">
        <label className="cwui-check"><input id="cw-cert-usage-ft" type="checkbox" checked={usageEditor.forwardTrust} disabled={!usageEditor.row.ca} onChange={(event) => setUsageEditor((current) => current ? { ...current, forwardTrust: event.target.checked } : current)} /><span>{isEnglish ? 'Forward Trust' : '转发信任'}</span></label>
      </CwFormRow>
      <CwFormRow label="">
        <label className="cwui-check"><input id="cw-cert-usage-fu" type="checkbox" checked={usageEditor.forwardUntrust} disabled={!usageEditor.row.ca} onChange={(event) => setUsageEditor((current) => current ? { ...current, forwardUntrust: event.target.checked } : current)} /><span>{isEnglish ? 'Forward Untrust' : '转发不信任'}</span></label>
      </CwFormRow>
      <CwFormRow label="">
        <label className="cwui-check"><input id="cw-cert-usage-root" type="checkbox" checked={usageEditor.trustedRoot} disabled={!usageEditor.row.ca} onChange={(event) => setUsageEditor((current) => current ? { ...current, trustedRoot: event.target.checked } : current)} /><span>{isEnglish ? 'Trusted Root CA' : '受信任根 CA'}</span></label>
      </CwFormRow>
      <div className="cwui-acl-help">{isEnglish ? 'Forward Trust and Forward Untrust use one RSA and one ECDSA certificate slot each. Trusted Root CA accepts multiple certificates.' : '转发信任与转发不信任各自使用一个 RSA 与一个 ECDSA 证书位置；受信任根 CA 可包含多个证书。'}</div>
      {formError ? <div className="cwui-form-error">{formError}</div> : null}
    </CwDialog>
  ) : null

  const transferDialog = transfer ? (
    <CwDialog
      title={transfer.mode === 'import' ? (isEnglish ? 'Import Certificate' : '导入证书') : (isEnglish ? 'Export Certificate' : '导出证书')}
      isEnglish={isEnglish}
      onCancel={closeTransfer}
      onConfirm={() => void runTransfer()}
      confirmDisabled={transferring}
      confirmLabel={transfer.mode === 'import' ? (isEnglish ? 'Choose File and Import' : '选择文件并导入') : (isEnglish ? 'Choose Location and Export' : '选择位置并导出')}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      width={500}
      className="cwui-cert-transfer-dialog"
    >
      <CwFormRow label={isEnglish ? 'Certificate Type' : '证书类型'}>
        <span>{isEnglish ? 'Local' : '本地'}</span>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Certificate Name' : '证书名称'}>
        <input id="cw-cert-transfer-name" className="cwui-input" value={transfer.name} maxLength={63} spellCheck={false} autoComplete="off" readOnly={transfer.mode === 'export'} onChange={(event) => setTransfer((current) => current ? { ...current, name: event.target.value } : current)} />
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'File Format' : '文件格式'}>
        <select id="cw-cert-transfer-format" className="cwui-select" value={transfer.format} onChange={(event) => setTransfer((current) => current ? { ...current, format: event.target.value as TransferFormat } : current)}>
          {TRANSFER_FORMATS.map((format) => <option key={format.value} value={format.value}>{isEnglish ? format.en : format.zh}</option>)}
        </select>
      </CwFormRow>
      <div className="cwui-acl-help">
        {transfer.mode === 'import'
          ? (isEnglish ? 'The file picker opens next. The selected file is imported; private key import, a separate key file and passphrase fields are not available in this client yet.' : '下一步将打开文件选择器。当前客户端暂不支持单独导入私钥、密钥文件和密码短语字段。')
          : (isEnglish ? 'The save dialog opens next. The exported file format follows the selected File Format.' : '下一步将打开保存对话框；导出格式按所选的“文件格式”执行。')}
      </div>
      {transferError ? <div className="cwui-form-error">{transferError}</div> : null}
    </CwDialog>
  ) : null

  const renewDialog = renewRow ? (
    <CwDialog
      title={isEnglish ? `Renew Certificate — ${renewRow.name}` : `续期证书 — ${renewRow.name}`}
      isEnglish={isEnglish}
      onCancel={closeRenew}
      onConfirm={() => void saveRenew()}
      confirmDisabled={renewing}
      confirmLabel={isEnglish ? 'OK' : '确定'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      width={300}
    >
      <CwFormRow label={isEnglish ? 'New Expiration Interval (days)' : '新有效期（天）'}>
        <input id="cw-cert-renew-days" className="cwui-input" value={renewDays} inputMode="numeric" spellCheck={false} onChange={(event) => { setRenewDays(event.target.value.replace(/[^\d]/g, '')); setRenewError('') }} />
      </CwFormRow>
      {renewError ? <div className="cwui-form-error">{renewError}</div> : null}
    </CwDialog>
  ) : null

  const infoDialog = info ? (
    <CwDialog
      title={isEnglish ? 'Certificate information (Read Only)' : '证书信息（只读）'}
      isEnglish={isEnglish}
      width={600}
      className="cwui-cert-info-dialog"
      onCancel={() => setInfo(null)}
      onConfirm={() => setInfo(null)}
      footer={(
        <>
          {info.kind === 'device' ? (
            <button
              type="button"
              className="cwui-btn"
              disabled={offline || !canRevokeRow(info.row)}
              onClick={() => void revokeRow(info.row)}
            >
              {isEnglish ? 'Revoke' : '吊销'}
            </button>
          ) : null}
          <button type="button" className="cwui-btn cwui-btn-primary" onClick={() => setInfo(null)}>{isEnglish ? 'OK' : '确定'}</button>
          <button type="button" className="cwui-btn" onClick={() => setInfo(null)}>{isEnglish ? 'Cancel' : '取消'}</button>
        </>
      )}
    >
      <CwFormRow label={isEnglish ? 'Name' : '名称'}>
        <input className="cwui-input" value={info.row.name} readOnly />
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Subject' : '主题'}>
        <textarea className="cwui-input cwui-cert-info-text" value={info.row.subject || ''} readOnly />
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Issuer' : '颁发者'}>
        <textarea className="cwui-input cwui-cert-info-text" value={info.row.issuer || ''} readOnly />
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Not Valid Before' : '生效时间'}>
        <input className="cwui-input" value={info.row.notBefore || ''} readOnly />
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Not Valid After' : '失效时间'}>
        <input className="cwui-input" value={info.row.notAfter || ''} readOnly />
      </CwFormRow>
      {info.kind === 'device' ? (
        <>
          <CwFormRow label={isEnglish ? 'Algorithm' : '算法'}>
            <input className="cwui-input" value={info.row.algorithm || ''} readOnly />
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Certificate Authority' : '证书颁发机构'}>
            <input type="checkbox" checked={info.row.ca} disabled readOnly />
          </CwFormRow>
          <div className="cwui-cert-info-usage">
            <label className="cwui-check"><input type="checkbox" checked={info.row.usage.forwardTrust} disabled readOnly /><span>{isEnglish ? 'Forward Trust Certificate' : '转发信任证书'}</span></label>
            <label className="cwui-check"><input type="checkbox" checked={info.row.usage.forwardUntrust} disabled readOnly /><span>{isEnglish ? 'Forward Untrust Certificate' : '转发不信任证书'}</span></label>
            <label className="cwui-check"><input type="checkbox" checked={info.row.usage.trustedRoot} disabled readOnly /><span>{isEnglish ? 'Trusted Root CA' : '受信任根 CA'}</span></label>
          </div>
        </>
      ) : (
        <CwFormRow label={isEnglish ? 'Status' : '状态'}>
          <input className="cwui-input" value={statusLabel(info.row.status, isEnglish)} readOnly />
        </CwFormRow>
      )}
    </CwDialog>
  ) : null

  return (
    <div className="cwui-page cwui-cert-page">
      {error ? <div className="cwui-banner cwui-banner-error">{error}</div> : null}
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：证书编辑已禁用。'}</div> : null}
      <CwPageTabs
        items={[
          { key: 'device', label: isEnglish ? 'Device Certificates' : '设备证书' },
          { key: 'trusted', label: isEnglish ? 'Default Trusted Certificate Authorities' : '默认受信任证书颁发机构' }
        ]}
        active={activeTab}
        onChange={(key) => selectTab(key as CertTab)}
      />
      <div className="cwui-topline">
        <CwSearchBar
          value={query}
          onChange={setQuery}
          count={activeTab === 'device' ? filteredDeviceRows.length : filteredTrustedRows.length}
          isEnglish={isEnglish}
        />
      </div>
      {activeTab === 'device' ? (
        <CwGrid
          groups={[{ columns: deviceColumns }]}
          rows={filteredDeviceRows}
          rowKey={(row) => row.key}
          selectedKeys={selectedKeys}
          onSelectKeys={setSelectedKeys}
          loading={loading}
          isEnglish={isEnglish}
        />
      ) : (
        <CwGrid
          groups={[{ columns: trustedColumns }]}
          rows={filteredTrustedRows}
          rowKey={(row) => row.key}
          selectedKeys={selectedKeys}
          onSelectKeys={setSelectedKeys}
          loading={loading}
          isEnglish={isEnglish}
        />
      )}
      <CwActionBar actions={activeTab === 'device' ? deviceActions : trustedActions} />
      {generateDialog}
      {recertUsageDialog}
      {transferDialog}
      {renewDialog}
      {infoDialog}
    </div>
  )
}
