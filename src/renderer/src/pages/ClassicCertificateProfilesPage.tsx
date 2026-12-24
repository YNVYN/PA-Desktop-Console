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
  applyCertProfile,
  defaultCertProfile,
  readCertProfile,
  validateCertProfile,
  type CertProfileCaRow,
  type CertProfileEditor,
  type CertProfileUsername
} from './CertificateProfilesPage'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
const BASE = '/config/shared/certificate-profile'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'certificate-profile' }]
const CERT_STEPS: PathStep[] = [{ key: 'shared' }, { key: 'certificate' }]

interface Row {
  key: string
  name: string
  entry: XmlElement
  data: ReturnType<typeof readCertProfile>
}

export function ClassicCertificateProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [certificates, setCertificates] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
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
        return { key: name, name, entry, data: readCertProfile(entry, () => 'row') }
      })
      .filter(({ name, data }) => !needle || [name, data.usernameField, data.domain, ...data.caRows.map((row) => row.name)].join(' ').toLowerCase().includes(needle))
  }, [entries, query])

  const selectedEntries = useMemo(() => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')), [entries, selectedKeys])

  const columns = useMemo(
    () => [
      { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 190, render: (row: Row) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row.entry) }}>{row.name}</button> },
      { key: 'username', label: isEnglish ? 'USERNAME FIELD' : '用户名字段', width: 230, render: (row: Row) => row.data.usernameField || '—' },
      { key: 'domain', label: isEnglish ? 'USER DOMAIN' : '用户域', width: 150, render: (row: Row) => row.data.domain || '—' },
      { key: 'ca', label: isEnglish ? 'CA CERTIFICATES' : 'CA 证书', width: 260, render: (row: Row) => row.data.caRows.length > 0 ? row.data.caRows.map((item) => item.name).join(', ') : '—' },
      { key: 'verify', label: 'CRL / OCSP', width: 130, render: (row: Row) => `${row.data.useCrl ? 'CRL' : '—'} / ${row.data.useOcsp ? 'OCSP' : '—'}` }
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isEnglish]
  )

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
        ? { action: 'set', xpath: BASE, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${BASE}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `Certificate profile “${name}” created (not yet committed).` : `已创建证书配置“${name}”（尚未提交）。`
        : isEnglish ? `Certificate profile “${name}” saved (not yet committed).` : `已保存证书配置“${name}”（尚未提交）。`, 'success')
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
      title: isEnglish ? 'Delete Certificate Profile' : '删除证书配置',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete certificate profile “${selectedEntries[0].attributes.name ?? ''}”?` : `确定删除证书配置“${selectedEntries[0].attributes.name ?? ''}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected certificate profiles?` : `确定删除选中的 ${selectedEntries.length} 个证书配置吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} certificate profile(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个证书配置（尚未提交）。`, 'success')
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
      title={editor.isNew ? (isEnglish ? 'Add Certificate Profile' : '新建证书配置') : (isEnglish ? `Edit Certificate Profile — ${editor.name}` : `编辑证书配置 — ${editor.name}`)}
      isEnglish={isEnglish}
      onCancel={closeEditor}
      onConfirm={() => void save()}
      confirmDisabled={saving}
      confirmLabel={isEnglish ? 'Save Certificate Profile' : '保存证书配置'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      width={1120}
    >
      <div className="cwui-cp-dialog">
        <CwFormRow label={isEnglish ? 'Name' : '名称'}>
          <input id="cw-cp-name" className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Username Field' : '用户名字段'}>
          <select id="cw-cp-username" className="cwui-select" value={editor.usernameField} onChange={(event) => updateEditor({ usernameField: event.target.value as CertProfileUsername })}>
            <option value="">{isEnglish ? 'Not set' : '未设置'}</option>
            <option value="subject-common-name">{isEnglish ? 'Subject Common Name' : '主题通用名称'}</option>
            <option value="subject-alt-email">{isEnglish ? 'Subject Alternative Name: Email' : '主题备用名称：Email'}</option>
            <option value="subject-alt-principal-name">{isEnglish ? 'Subject Alternative Name: Principal Name' : '主题备用名称：Principal Name'}</option>
          </select>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'User Domain' : '用户域'}>
          <input id="cw-cp-domain" className="cwui-input" value={editor.domain} maxLength={63} spellCheck={false} onChange={(event) => updateEditor({ domain: event.target.value })} />
        </CwFormRow>
        <CwFormRow label="">
          <div className="cwui-check-row">
            <label className="cwui-check"><input id="cw-cp-usecrl" type="checkbox" checked={editor.useCrl} onChange={(event) => updateEditor({ useCrl: event.target.checked })} /><span>{isEnglish ? 'Use CRL' : '使用 CRL'}</span></label>
            <label className="cwui-check"><input id="cw-cp-useocsp" type="checkbox" checked={editor.useOcsp} onChange={(event) => updateEditor({ useOcsp: event.target.checked })} /><span>{isEnglish ? 'Use OCSP' : '使用 OCSP'}</span></label>
            <label className="cwui-check"><input id="cw-cp-excludenonce" type="checkbox" checked={editor.ocspExcludeNonce} onChange={(event) => updateEditor({ ocspExcludeNonce: event.target.checked })} /><span>{isEnglish ? 'Exclude OCSP Nonce' : '排除 OCSP Nonce'}</span></label>
          </div>
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'CRL Receive Timeout (s)' : 'CRL 接收超时（秒）'}>
          <input id="cw-cp-crl-timeout" className="cwui-input" value={editor.crlTimeout} spellCheck={false} onChange={(event) => updateEditor({ crlTimeout: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'OCSP Receive Timeout (s)' : 'OCSP 接收超时（秒）'}>
          <input id="cw-cp-ocsp-timeout" className="cwui-input" value={editor.ocspTimeout} spellCheck={false} onChange={(event) => updateEditor({ ocspTimeout: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Certificate Status Timeout (s)' : '证书状态超时（秒）'}>
          <input id="cw-cp-status-timeout" className="cwui-input" value={editor.certStatusTimeout} spellCheck={false} onChange={(event) => updateEditor({ certStatusTimeout: event.target.value })} />
        </CwFormRow>
        <CwFormRow label="">
          <div className="cwui-check-column">
            <label className="cwui-check"><input id="cw-cp-block-unknown" type="checkbox" checked={editor.blockUnknown} onChange={(event) => updateEditor({ blockUnknown: event.target.checked })} /><span>{isEnglish ? 'Block if certificate status is unknown' : '证书状态未知时阻断'}</span></label>
            <label className="cwui-check"><input id="cw-cp-block-timeout" type="checkbox" checked={editor.blockTimeout} onChange={(event) => updateEditor({ blockTimeout: event.target.checked })} /><span>{isEnglish ? 'Block if status cannot be retrieved within timeout' : '超时无法获取状态时阻断'}</span></label>
            <label className="cwui-check"><input id="cw-cp-block-unauthenticated" type="checkbox" checked={editor.blockUnauthenticated} onChange={(event) => updateEditor({ blockUnauthenticated: event.target.checked })} /><span>{isEnglish ? 'Block if certificate was not issued to the authenticating device' : '证书非签发给认证设备时阻断'}</span></label>
            <label className="cwui-check"><input id="cw-cp-block-expired" type="checkbox" checked={editor.blockExpired} onChange={(event) => updateEditor({ blockExpired: event.target.checked })} /><span>{isEnglish ? 'Block sessions with expired certificates' : '阻断使用过期证书的会话'}</span></label>
          </div>
        </CwFormRow>
        <div className="cwui-section-title">
          {isEnglish ? 'CA Certificates' : 'CA 证书'}
          <button type="button" className="cwui-btn" onClick={addCaRow}>{isEnglish ? 'Add CA Certificate' : '添加 CA 证书'}</button>
        </div>
        {editor.caRows.length === 0 ? <div className="cwui-acl-help">{isEnglish ? 'No CA certificates.' : '尚未配置 CA 证书。'}</div> : (
          <div className="cwui-auth-grid-wrap">
            <table className="cwui-auth-grid cwui-cp-ca-grid">
              <thead><tr><th>{isEnglish ? 'CA Certificate' : 'CA 证书'}</th><th>{isEnglish ? 'Default OCSP URL' : '默认 OCSP URL'}</th><th>{isEnglish ? 'OCSP Verify Certificate' : 'OCSP 验证证书'}</th><th>{isEnglish ? 'Template Name/OID' : '模板名称/OID'}</th><th /></tr></thead>
              <tbody>
                {editor.caRows.map((row, index) => (
                  <tr key={row.key}>
                    <td><select id={`cw-cp-ca-name-${index}`} className="cwui-select" value={row.name} onChange={(event) => updateCaRow(row.key, { name: event.target.value })}>
                      <option value="">{isEnglish ? 'Select a certificate...' : '请选择证书...'}</option>
                      {certificates.map((cert) => <option key={cert} value={cert}>{cert}</option>)}
                      {row.name && !certificates.includes(row.name) ? <option value={row.name}>{row.name}</option> : null}
                    </select></td>
                    <td><input id={`cw-cp-ca-url-${index}`} className="cwui-input" value={row.defaultOcspUrl} spellCheck={false} onChange={(event) => updateCaRow(row.key, { defaultOcspUrl: event.target.value })} /></td>
                    <td><select id={`cw-cp-ca-verify-${index}`} className="cwui-select" value={row.ocspVerifyCert} onChange={(event) => updateCaRow(row.key, { ocspVerifyCert: event.target.value })}>
                      <option value="">{isEnglish ? 'None' : '无'}</option>
                      {certificates.map((cert) => <option key={cert} value={cert}>{cert}</option>)}
                      {row.ocspVerifyCert && !certificates.includes(row.ocspVerifyCert) ? <option value={row.ocspVerifyCert}>{row.ocspVerifyCert}</option> : null}
                    </select></td>
                    <td><input id={`cw-cp-ca-template-${index}`} className="cwui-input" value={row.templateName} spellCheck={false} onChange={(event) => updateCaRow(row.key, { templateName: event.target.value })} /></td>
                    <td><button type="button" className="cwui-btn" onClick={() => removeCaRow(row.key)}>{isEnglish ? 'Remove' : '移除'}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {formError ? <div className="cwui-form-error">{formError}</div> : null}
      </div>
    </CwDialog>
  ) : null

  return (
    <div className="cwui-page cwui-cp-page">
      {error ? <div className="cwui-banner cwui-banner-error">{error}</div> : null}
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：证书配置编辑已禁用。'}</div> : null}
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
