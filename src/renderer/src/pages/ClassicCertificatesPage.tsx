import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Download, RefreshCw, ShieldCheck, Upload } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { isMissingNodeError, parseConfigResponse } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import {
  buildCertificateGenerateCommand,
  defaultCertificateGenerate,
  clearCertificateUsageForDelete,
  readCertificate,
  readCertificateUsage,
  saveCertificateUsage,
  usageSummary,
  validateCertificateGenerate,
  validateCertificateImport,
  type CertificateGenerateForm,
  type CertificateRow,
  type CertificateUsageEditor
} from './CertificatesPage'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const BASE = '/config/shared/certificate'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'certificate' }]
const SSL_DECRYPT_XPATH = '/config/shared/ssl-decrypt'
const SSL_STEPS: PathStep[] = [{ key: 'shared' }, { key: 'ssl-decrypt' }]

interface Row extends CertificateRow {
  key: string
  entry: XmlElement
  usage: ReturnType<typeof readCertificateUsage>
}

export function ClassicCertificatesPage(): JSX.Element {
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
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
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
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE })).catch(emptyIfMissing),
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

  const rows = useMemo<Row[]>(() => {
    const needle = query.trim().toLowerCase()
    return [...entries]
      .sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
      .map((entry) => {
        const cert = readCertificate(entry)
        return { key: entry.attributes.name ?? '', entry, ...cert, usage: readCertificateUsage(sslDecrypt, cert) }
      })
      .filter((row) => !needle || [row.name, row.commonName, row.algorithm, row.status, usageSummary(row.usage, isEnglish)].join(' ').toLowerCase().includes(needle))
  }, [entries, query, sslDecrypt, isEnglish])

  const selectedEntries = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])

  const columns = useMemo(
    () => [
      { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 220, render: (row: Row) => row.name },
      { key: 'common', label: isEnglish ? 'COMMON NAME' : '通用名称', width: 260, render: (row: Row) => row.commonName || '—' },
      { key: 'type', label: isEnglish ? 'TYPE' : '类型', width: 150, render: (row: Row) => row.ca ? (isEnglish ? 'Trusted CA' : '受信任 CA') : (isEnglish ? 'Device Certificate' : '设备证书') },
      { key: 'usage', label: isEnglish ? 'USAGE' : '用途', width: 260, render: (row: Row) => usageSummary(row.usage, isEnglish) || '—' },
      { key: 'status', label: isEnglish ? 'STATUS' : '状态', width: 110, render: (row: Row) => row.status },
      { key: 'expires', label: isEnglish ? 'EXPIRES' : '到期时间', width: 220, render: (row: Row) => row.notAfter || '—' },
      { key: 'actions', label: isEnglish ? 'ACTIONS' : '操作', width: 110, render: (row: Row) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); setFormError(''); setUsageEditor({ row, ...readCertificateUsage(sslDecrypt, row) }) }}>{isEnglish ? 'Usage' : '用途'}</button> }
    ],
    [isEnglish, sslDecrypt]
  )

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
    if (!transfer || offline) return
    setTransferError('')
    if (transfer.mode === 'import') {
      const nameError = validateCertificateImport(transfer.name, isEnglish, entries.map((entry) => entry.attributes.name ?? ''))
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
    const validationError = validateCertificateGenerate(form, isEnglish, entries.map((entry) => entry.attributes.name ?? ''))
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
    if (offline || selectedEntries.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Certificate' : '删除证书',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete certificate “${selectedEntries[0].name}”?` : `确定删除证书“${selectedEntries[0].name}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected certificates?` : `确定删除选中的 ${selectedEntries.length} 个证书吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Forward Trust, Forward Untrust and Trusted Root CA usage for selected certificates is cleared automatically; other references may still block deletion.']
        : ['删除会写入候选配置，提交后生效。', '选中证书的转发信任、转发不信任与受信任根 CA 用途会自动解除；其他引用仍可能导致删除失败。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedEntries) {
        await clearCertificateUsageForDelete(row)
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} certificate(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个证书（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const actions = [
    { key: 'generate', label: isEnglish ? 'Generate' : '生成', icon: <CirclePlus size={14} />, onClick: openGenerate, disabled: offline },
    { key: 'import', label: isEnglish ? 'Import' : '导入', icon: <Upload size={14} />, onClick: openImport, disabled: offline },
    { key: 'export', label: isEnglish ? 'Export' : '导出', icon: <Download size={14} />, onClick: () => openExport(selectedEntries[0]?.name ?? ''), disabled: offline || selectedEntries.length !== 1 },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || selectedEntries.length === 0 },
    { key: 'refresh', label: isEnglish ? 'Refresh' : '刷新', icon: <RefreshCw size={14} />, onClick: reload, disabled: loading }
  ]

  const dialog = form ? (
    <CwDialog
      title={isEnglish ? 'Generate Certificate' : '生成证书'}
      isEnglish={isEnglish}
      onCancel={closeGenerate}
      onConfirm={() => void generate()}
      confirmDisabled={generating}
      confirmLabel={isEnglish ? 'Generate Certificate' : '生成证书'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      width={680}
    >
      <CwFormRow label={isEnglish ? 'Certificate Name' : '证书名称'}>
        <input id="cw-cert-name" className="cwui-input" value={form.name} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateForm({ name: event.target.value })} />
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Common Name' : '通用名称'}>
        <input id="cw-cert-common" className="cwui-input" value={form.commonName} maxLength={255} spellCheck={false} autoComplete="off" onChange={(event) => updateForm({ commonName: event.target.value })} />
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Key Size' : '密钥长度'}>
        <select id="cw-cert-bits" className="cwui-select" value={form.bits} onChange={(event) => updateForm({ bits: event.target.value as CertificateGenerateForm['bits'] })}>
          <option value="2048">2048</option>
          <option value="3072">3072</option>
          <option value="4096">4096</option>
        </select>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Digest' : '摘要算法'}>
        <select id="cw-cert-digest" className="cwui-select" value={form.digest} onChange={(event) => updateForm({ digest: event.target.value as CertificateGenerateForm['digest'] })}>
          <option value="sha256">SHA256</option>
          <option value="sha384">SHA384</option>
          <option value="sha512">SHA512</option>
        </select>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Validity (Days)' : '有效期（天）'}>
        <input id="cw-cert-days" className="cwui-input" value={form.days} spellCheck={false} placeholder="30" onChange={(event) => updateForm({ days: event.target.value })} />
      </CwFormRow>
      <CwFormRow label="">
        <label className="cwui-check"><input id="cw-cert-ca" type="checkbox" checked={form.ca} onChange={(event) => updateForm({ ca: event.target.checked })} /><span>{isEnglish ? 'Certificate Authority (CA)' : '证书颁发机构（CA）'}</span></label>
      </CwFormRow>
      {formError ? <div className="cwui-form-error">{formError}</div> : null}
    </CwDialog>
  ) : null

  const usageDialog = usageEditor ? (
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
      width={620}
    >
      <CwFormRow label={isEnglish ? 'Certificate Name' : '证书名称'}>
        <input id="cw-cert-transfer-name" className="cwui-input" value={transfer.name} maxLength={63} spellCheck={false} autoComplete="off" readOnly={transfer.mode === 'export'} onChange={(event) => setTransfer((current) => current ? { ...current, name: event.target.value } : current)} />
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Format' : '格式'}>
        <select id="cw-cert-transfer-format" className="cwui-select" value="pem" onChange={() => undefined}><option value="pem">PEM</option></select>
      </CwFormRow>
      <div className="cwui-acl-help">{transfer.mode === 'import' ? (isEnglish ? 'The file picker opens next. Only a certificate file is imported; the private key is not included.' : '下一步将打开文件选择器。仅导入证书文件，不包含私钥。') : (isEnglish ? 'The save dialog opens next. The exported file contains the certificate only.' : '下一步将打开保存对话框。导出文件仅包含证书。')}</div>
      {transferError ? <div className="cwui-form-error">{transferError}</div> : null}
    </CwDialog>
  ) : null

  return (
    <div className="cwui-page cwui-cert-page">
      {error ? <div className="cwui-banner cwui-banner-error">{error}</div> : null}
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：证书编辑已禁用。'}</div> : null}
      <div className="cwui-toolbar">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
        <button type="button" className="cwui-btn" onClick={reload} disabled={loading}>{isEnglish ? 'Refresh' : '刷新'}</button>
      </div>
      <CwGrid
        groups={[{ columns }]}
        rows={rows}
        rowKey={(row) => row.key}
        selectedKeys={selectedKeys}
        onSelectKeys={setSelectedKeys}
        loading={loading}
        isEnglish={isEnglish}
      />
      <CwActionBar actions={actions} />
      {dialog}
      {transferDialog}
      {usageDialog}
    </div>
  )
}
