import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, RefreshCw } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import {
  applySslTls,
  defaultSslTls,
  readSslTls,
  validateSslTls,
  type SslTlsEditor,
  type TlsVersion
} from './SslTlsProfilesPage'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const BASE = '/config/shared/ssl-tls-service-profile'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'ssl-tls-service-profile' }]
const CERT_STEPS: PathStep[] = [{ key: 'shared' }, { key: 'certificate' }]
const VERSIONS = ['tls1-0', 'tls1-1', 'tls1-2', 'tls1-3'] as const

interface Row {
  key: string
  name: string
  entry: XmlElement
  data: ReturnType<typeof readSslTls>
}

export function ClassicSslTlsProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [certificates, setCertificates] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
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
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE })).catch(emptyIfMissing),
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

  const rows = useMemo<Row[]>(() => {
    const needle = query.trim().toLowerCase()
    return [...entries]
      .sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
      .map((entry) => {
        const name = entry.attributes.name ?? ''
        return { key: name, name, entry, data: readSslTls(entry) }
      })
      .filter(({ name, data }) => !needle || [name, data.certificate, data.minVersion, data.maxVersion].join(' ').toLowerCase().includes(needle))
  }, [entries, query])

  const selectedEntries = useMemo(() => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')), [entries, selectedKeys])

  const columns = useMemo(
    () => [
      { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 220, render: (row: Row) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row.entry) }}>{row.name}</button> },
      { key: 'cert', label: isEnglish ? 'CERTIFICATE' : '证书', width: 260, render: (row: Row) => row.data.certificate || '—' },
      { key: 'versions', label: isEnglish ? 'TLS VERSIONS' : 'TLS 版本', width: 200, render: (row: Row) => `${row.data.minVersion} – ${row.data.maxVersion}` },
      { key: 'algorithms', label: isEnglish ? 'ALGORITHMS' : '算法', width: 120, render: () => isEnglish ? 'Configured' : '已配置' }
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isEnglish]
  )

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
        ? { action: 'set', xpath: BASE, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${BASE}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `SSL/TLS service profile “${name}” created (not yet committed).` : `已创建 SSL/TLS 服务配置文件“${name}”（尚未提交）。`
        : isEnglish ? `SSL/TLS service profile “${name}” saved (not yet committed).` : `已保存 SSL/TLS 服务配置文件“${name}”（尚未提交）。`, 'success')
      setEditor(null)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedEntries.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete SSL/TLS Service Profile' : '删除 SSL/TLS 服务配置文件',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete SSL/TLS service profile “${selectedEntries[0].attributes.name ?? ''}”?` : `确定删除 SSL/TLS 服务配置文件“${selectedEntries[0].attributes.name ?? ''}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected SSL/TLS service profiles?` : `确定删除选中的 ${selectedEntries.length} 个 SSL/TLS 服务配置文件吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} SSL/TLS service profile(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个 SSL/TLS 服务配置文件（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || selectedEntries.length === 0 },
    { key: 'refresh', label: isEnglish ? 'Refresh' : '刷新', icon: <RefreshCw size={14} />, onClick: reload, disabled: loading }
  ]

  const dialog = editor ? (
    <CwDialog
      title={editor.isNew ? (isEnglish ? 'Add SSL/TLS Service Profile' : '新建 SSL/TLS 服务配置文件') : (isEnglish ? `Edit SSL/TLS Service Profile — ${editor.name}` : `编辑 SSL/TLS 服务配置文件 — ${editor.name}`)}
      isEnglish={isEnglish}
      onCancel={closeEditor}
      onConfirm={() => void save()}
      confirmDisabled={saving}
      confirmLabel={isEnglish ? 'Save SSL/TLS Service Profile' : '保存 SSL/TLS 服务配置文件'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      width={860}
    >
      <CwFormRow label={isEnglish ? 'Name' : '名称'}>
        <input id="cw-ssl-name" className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={127} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Certificate' : '证书'}>
        <select id="cw-ssl-certificate" className="cwui-select" value={editor.certificate} onChange={(event) => updateEditor({ certificate: event.target.value })}>
          <option value="">{isEnglish ? 'Select a certificate...' : '请选择证书...'}</option>
          {certificates.map((name) => <option key={name} value={name}>{name}</option>)}
          {editor.certificate && !certificates.includes(editor.certificate) ? <option value={editor.certificate}>{editor.certificate}</option> : null}
        </select>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Minimum TLS Version' : '最低 TLS 版本'}>
        <select id="cw-ssl-min" className="cwui-select" value={editor.minVersion} onChange={(event) => updateMinVersion(event.target.value as TlsVersion)}>
          {VERSIONS.map((version) => <option key={version} value={version}>{version}</option>)}
        </select>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Maximum TLS Version' : '最高 TLS 版本'}>
        <select id="cw-ssl-max" className="cwui-select" value={editor.maxVersion} onChange={(event) => updateMaxVersion(event.target.value as TlsVersion)}>
          {VERSIONS.map((version) => <option key={version} value={version}>{version}</option>)}
        </select>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Key Exchange Algorithms' : '密钥交换算法'}>
        <div className="cwui-check-row">
          <label className="cwui-check"><input id="cw-ssl-key-rsa" type="checkbox" checked={editor.keyxchgRsa} onChange={(event) => updateEditor({ keyxchgRsa: event.target.checked })} /><span>RSA</span></label>
          <label className="cwui-check"><input id="cw-ssl-key-dhe" type="checkbox" checked={editor.keyxchgDhe} onChange={(event) => updateEditor({ keyxchgDhe: event.target.checked })} /><span>DHE</span></label>
          <label className="cwui-check"><input id="cw-ssl-key-ecdhe" type="checkbox" checked={editor.keyxchgEcdhe} onChange={(event) => updateEditor({ keyxchgEcdhe: event.target.checked })} /><span>ECDHE</span></label>
        </div>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Encryption Algorithms' : '加密算法'}>
        <div className="cwui-check-row">
          <label className="cwui-check"><input id="cw-ssl-enc-aes128cbc" type="checkbox" checked={editor.encAes128Cbc} onChange={(event) => updateEditor({ encAes128Cbc: event.target.checked })} /><span>AES-128-CBC</span></label>
          <label className="cwui-check"><input id="cw-ssl-enc-aes256cbc" type="checkbox" checked={editor.encAes256Cbc} onChange={(event) => updateEditor({ encAes256Cbc: event.target.checked })} /><span>AES-256-CBC</span></label>
          <label className="cwui-check"><input id="cw-ssl-enc-aes128gcm" type="checkbox" checked={editor.encAes128Gcm} onChange={(event) => updateEditor({ encAes128Gcm: event.target.checked })} /><span>AES-128-GCM</span></label>
          <label className="cwui-check"><input id="cw-ssl-enc-aes256gcm" type="checkbox" checked={editor.encAes256Gcm} onChange={(event) => updateEditor({ encAes256Gcm: event.target.checked })} /><span>AES-256-GCM</span></label>
          <label className="cwui-check"><input id="cw-ssl-enc-chacha" type="checkbox" checked={editor.encChacha20} onChange={(event) => updateEditor({ encChacha20: event.target.checked })} /><span>AES-CHACHA20-POLY1305</span></label>
        </div>
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Authentication Algorithms' : '认证算法'}>
        <div className="cwui-check-row">
          <label className="cwui-check"><input id="cw-ssl-auth-sha1" type="checkbox" checked={editor.authSha1} onChange={(event) => updateEditor({ authSha1: event.target.checked })} /><span>SHA1</span></label>
          <label className="cwui-check"><input id="cw-ssl-auth-sha256" type="checkbox" checked={editor.authSha256} onChange={(event) => updateEditor({ authSha256: event.target.checked })} /><span>SHA256</span></label>
          <label className="cwui-check"><input id="cw-ssl-auth-sha384" type="checkbox" checked={editor.authSha384} onChange={(event) => updateEditor({ authSha384: event.target.checked })} /><span>SHA384</span></label>
        </div>
      </CwFormRow>
      {formError ? <div className="cwui-form-error">{formError}</div> : null}
    </CwDialog>
  ) : null

  return (
    <div className="cwui-page cwui-ssl-page">
      {error ? <div className="cwui-banner cwui-banner-error">{error}</div> : null}
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：SSL/TLS 服务配置文件编辑已禁用。'}</div> : null}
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
    </div>
  )
}
