import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Copy, FileDown } from 'lucide-react'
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
import { downloadTextFile } from '../lib/format'
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDeviceGeneric.css'

const BASE = '/config/shared/scep'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'scep' }]
const SHARED_CERT_STEPS: PathStep[] = [{ key: 'shared' }, { key: 'certificate' }]
const PREDEFINED_CERT_STEPS: PathStep[] = [{ key: 'predefined' }, { key: 'certificate' }]
const DIGESTS = ['SHA1', 'SHA256', 'SHA384', 'SHA512']
const BITS = ['1024', '2048', '3072', '4096']
type ChallengeMode = 'none' | 'fixed' | 'dynamic'
type SanType = 'none' | 'rfc822name' | 'dnsname' | 'uniform-resource-identifier'

interface ScepRow {
  key: string
  name: string
  entry: XmlElement
  caIdentityName: string
  serverUrl: string
}

interface ScepEditor {
  isNew: boolean
  originalName: string
  name: string
  challengeMode: ChallengeMode
  challengeFixed: string
  otpServerUrl: string
  otpUsername: string
  otpPassword: string
  scepUrl: string
  caIdentityName: string
  subject: string
  sanType: SanType
  sanValue: string
  bits: string
  digest: string
  useDigitalSignature: boolean
  useKeyEncipherment: boolean
  fingerprint: string
  caCert: string
  clientCert: string
  entry?: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}
function boolOf(parent: XmlElement | null | undefined, tag: string, fallback: boolean): boolean {
  const value = childOf(parent, tag)?.text?.trim().toLowerCase()
  if (!value) return fallback
  return value === 'yes' || value === 'true'
}
function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}
function setText(parent: XmlElement, tag: string, value: string): void {
  removeChildren(parent, tag)
  const trimmed = value.trim()
  if (!trimmed) return
  const child = emptyElement(tag)
  child.text = trimmed
  parent.children.push(child)
}
function replaceChild(parent: XmlElement, tag: string, child: XmlElement | null): void {
  removeChildren(parent, tag)
  if (child) parent.children.push(child)
}
function setUnion(parent: XmlElement, tag: string, child: XmlElement | null): void {
  replaceChild(parent, tag, child)
}
function defaultEditor(): Omit<ScepEditor, 'isNew' | 'originalName' | 'name'> {
  return {
    challengeMode: 'none',
    challengeFixed: '',
    otpServerUrl: '',
    otpUsername: '',
    otpPassword: '',
    scepUrl: '',
    caIdentityName: '',
    subject: 'CN=$USERNAME',
    sanType: 'none',
    sanValue: '',
    bits: '',
    digest: '',
    useDigitalSignature: true,
    useKeyEncipherment: true,
    fingerprint: '',
    caCert: '',
    clientCert: ''
  }
}
function readScep(entry: XmlElement): Omit<ScepEditor, 'isNew' | 'originalName' | 'name'> {
  const challenge = childOf(entry, 'scep-challenge')
  let challengeMode: ChallengeMode = 'none'
  let challengeFixed = ''
  let otpServerUrl = ''
  let otpUsername = ''
  let otpPassword = ''
  if (challenge) {
    if (childOf(challenge, 'fixed')) {
      challengeMode = 'fixed'
      challengeFixed = childOf(challenge, 'fixed')?.text?.trim() ?? ''
    } else if (childOf(challenge, 'dynamic')) {
      challengeMode = 'dynamic'
      const dynamic = childOf(challenge, 'dynamic')
      otpServerUrl = textOf(dynamic, 'otp-server-url')
      otpUsername = textOf(dynamic, 'username')
      otpPassword = ''
    }
  }
  const attributes = childOf(entry, 'certificate-attributes')
  let sanType: SanType = 'none'
  let sanValue = ''
  for (const key of ['rfc822name', 'dnsname', 'uniform-resource-identifier'] as SanType[]) {
    if (childOf(attributes, key)) {
      sanType = key
      sanValue = childOf(attributes, key)?.text?.trim() ?? ''
      break
    }
  }
  const rsa = childOf(childOf(entry, 'algorithm'), 'rsa')
  const ecdsa = childOf(childOf(entry, 'algorithm'), 'ecdsa')
  const bits = textOf(rsa, 'rsa-nbits') || textOf(ecdsa, 'ecdsa-nbits')
  return {
    challengeMode,
    challengeFixed,
    otpServerUrl,
    otpUsername,
    otpPassword,
    scepUrl: textOf(entry, 'scep-url'),
    caIdentityName: textOf(entry, 'ca-identity-name'),
    subject: textOf(entry, 'subject') || 'CN=$USERNAME',
    sanType,
    sanValue,
    bits,
    digest: textOf(entry, 'digest'),
    useDigitalSignature: boolOf(entry, 'use-as-digital-signature', true),
    useKeyEncipherment: boolOf(entry, 'use-for-key-encipherment', true),
    fingerprint: textOf(entry, 'fingerprint'),
    caCert: textOf(entry, 'scep-ca-cert'),
    clientCert: textOf(entry, 'scep-client-cert')
  }
}
function applyScep(editor: ScepEditor): XmlElement {
  const name = editor.name.trim()
  const entry = editor.entry ? cloneElement(editor.entry) : emptyElement('entry', { name })
  entry.attributes = { ...entry.attributes, name }
  const challenge = emptyElement('scep-challenge')
  if (editor.challengeMode === 'fixed') {
    const fixed = emptyElement('fixed')
    fixed.text = editor.challengeFixed
    challenge.children.push(fixed)
  } else if (editor.challengeMode === 'dynamic') {
    const dynamic = emptyElement('dynamic')
    if (editor.otpServerUrl.trim()) {
      const node = emptyElement('otp-server-url')
      node.text = editor.otpServerUrl.trim()
      dynamic.children.push(node)
    }
    if (editor.otpUsername.trim()) {
      const node = emptyElement('username')
      node.text = editor.otpUsername.trim()
      dynamic.children.push(node)
    }
    if (editor.otpPassword.trim()) {
      const node = emptyElement('password')
      node.text = editor.otpPassword.trim()
      dynamic.children.push(node)
    } else if (editor.entry) {
      const previousPassword = childOf(childOf(childOf(editor.entry, 'scep-challenge'), 'dynamic'), 'password')
      if (previousPassword) dynamic.children.push(cloneElement(previousPassword))
    }
    challenge.children.push(dynamic)
  } else {
    challenge.children.push(emptyElement('none'))
  }
  setUnion(entry, 'scep-challenge', challenge)
  setText(entry, 'scep-url', editor.scepUrl)
  setText(entry, 'ca-identity-name', editor.caIdentityName)
  setText(entry, 'subject', editor.subject || 'CN=$USERNAME')
  if (editor.bits.trim()) {
    const algorithm = emptyElement('algorithm')
    const rsa = emptyElement('rsa')
    const nbits = emptyElement('rsa-nbits')
    nbits.text = editor.bits.trim()
    rsa.children.push(nbits)
    algorithm.children.push(rsa)
    setUnion(entry, 'algorithm', algorithm)
  } else {
    removeChildren(entry, 'algorithm')
  }
  setText(entry, 'digest', editor.digest)
  if (editor.sanType !== 'none' && editor.sanValue.trim()) {
    const attributes = emptyElement('certificate-attributes')
    const value = emptyElement(editor.sanType)
    value.text = editor.sanValue.trim()
    attributes.children.push(value)
    setUnion(entry, 'certificate-attributes', attributes)
  } else {
    removeChildren(entry, 'certificate-attributes')
  }
  setText(entry, 'use-as-digital-signature', editor.useDigitalSignature ? 'yes' : 'no')
  setText(entry, 'use-for-key-encipherment', editor.useKeyEncipherment ? 'yes' : 'no')
  setText(entry, 'fingerprint', editor.fingerprint)
  setText(entry, 'scep-ca-cert', editor.caCert)
  setText(entry, 'scep-client-cert', editor.clientCert)
  return entry
}
function validateScep(editor: ScepEditor, isEnglish: boolean, allNames: string[]): string {
  const name = editor.name.trim()
  if (!name) return isEnglish ? 'Name is required.' : '名称为必填项。'
  if (name.length > 31) return isEnglish ? 'Name must be at most 31 characters.' : '名称最多 31 个字符。'
  if (allNames.some((existing) => existing === name && (editor.isNew || name !== editor.originalName))) {
    return isEnglish ? `A SCEP configuration named “${name}” already exists.` : `已存在名为“${name}”的 SCEP 配置。`
  }
  if (editor.challengeMode === 'fixed' && !editor.challengeFixed.trim()) {
    return isEnglish ? 'A fixed challenge value is required.' : '固定 Challenge 值不能为空。'
  }
  if (editor.challengeMode === 'dynamic' && editor.otpServerUrl.trim() && !/^https:\/\/.+/.test(editor.otpServerUrl.trim())) {
    return isEnglish ? 'OTP Server URL must start with https://.' : 'OTP 服务器 URL 必须以 https:// 开头。'
  }
  if (!editor.scepUrl.trim()) return isEnglish ? 'Server URL is required.' : '服务器 URL 为必填项。'
  if (!/^https:\/\/.+/.test(editor.scepUrl.trim())) return isEnglish ? 'Server URL must start with https://.' : '服务器 URL 必须以 https:// 开头。'
  if (!editor.caIdentityName.trim()) return isEnglish ? 'CA-IDENT Name is required.' : 'CA-IDENT 名称为必填项。'
  if (!editor.subject.trim()) return isEnglish ? 'Subject is required.' : '主题为必填项。'
  if (!editor.bits.trim()) return isEnglish ? 'Number of Bits is required.' : '位数（Number of Bits）为必填项。'
  if (!editor.digest.trim()) return isEnglish ? 'Digest for CSR is required.' : 'CSR 摘要算法为必填项。'
  return ''
}

export function ClassicScepPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [certificates, setCertificates] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<ScepEditor | null>(null)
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
        const [result, sharedCertResult, predefinedCertResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/certificate' })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/predefined/certificate' })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        setEntries((parseConfigResponse(result.raw, STEPS)?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const names = new Set<string>()
        for (const [raw, steps] of [[sharedCertResult.raw, SHARED_CERT_STEPS], [predefinedCertResult.raw, PREDEFINED_CERT_STEPS]] as Array<[string, PathStep[]]>) {
          for (const child of parseConfigResponse(raw, steps)?.children ?? []) {
            if (child.tag === 'entry' && child.attributes.name) names.add(child.attributes.name)
          }
        }
        setCertificates([...names].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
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
    return () => { cancelled = true }
  }, [reloadKey])

  const rows = useMemo<ScepRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return [...entries]
      .sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
      .map((entry) => {
        const data = readScep(entry)
        const name = entry.attributes.name ?? ''
        return { key: name, name, entry, caIdentityName: data.caIdentityName, serverUrl: data.scepUrl }
      })
      .filter((row) => !needle || [row.name, row.caIdentityName, row.serverUrl, 'shared', isEnglish ? 'shared' : '共享'].join(' ').toLowerCase().includes(needle))
  }, [entries, query, isEnglish])

  const selectedEntries = useMemo(() => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')), [entries, selectedKeys])
  const columns = useMemo(() => [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 220, render: (row: ScepRow) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row.entry) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 120, render: () => isEnglish ? 'Shared' : '共享' },
    { key: 'caIdentityName', label: isEnglish ? 'CA-IDENT NAME' : 'CA-IDENT 名称', width: 220, render: (row: ScepRow) => row.caIdentityName || '—' },
    { key: 'serverUrl', label: isEnglish ? 'SERVER URL' : '服务器 URL', width: 420, render: (row: ScepRow) => row.serverUrl || '—' }
  ], [isEnglish])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultEditor() })
    setFormError('')
  }
  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, ...readScep(entry), entry } as ScepEditor)
    setFormError('')
  }
  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }
  const updateEditor = (patch: Partial<ScepEditor>): void => {
    setEditor((current) => current ? { ...current, ...patch } : current)
    setFormError('')
  }
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const validationError = validateScep(editor, isEnglish, entries.map((entry) => entry.attributes.name ?? ''))
    if (validationError) { setFormError(validationError); return }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyScep(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: BASE, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${BASE}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `SCEP configuration “${editor.name.trim()}” created (not yet committed).` : `已创建 SCEP 配置“${editor.name.trim()}”（尚未提交）。`) : (isEnglish ? `SCEP configuration “${editor.name.trim()}” saved (not yet committed).` : `已保存 SCEP 配置“${editor.name.trim()}”（尚未提交）。`), 'success')
      setEditor(null)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally { setSaving(false) }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedEntries.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete SCEP Configuration' : '删除 SCEP 配置',
      message: selectedEntries.length === 1 ? (isEnglish ? `Delete SCEP configuration “${selectedEntries[0].attributes.name}”?` : `确定删除 SCEP 配置“${selectedEntries[0].attributes.name}”吗？`) : (isEnglish ? `Delete ${selectedEntries.length} selected SCEP configurations?` : `确定删除选中的 ${selectedEntries.length} 个 SCEP 配置吗？`),
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']` }))
      }
      notify(selectedEntries.length === 1 ? (isEnglish ? 'SCEP configuration deleted (not yet committed).' : '已删除 SCEP 配置（尚未提交）。') : (isEnglish ? `${selectedEntries.length} SCEP configurations deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个 SCEP 配置（尚未提交）。`), 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const cloneSelected = async (): Promise<void> => {
    if (offline || selectedEntries.length !== 1) return
    const source = selectedEntries[0]
    const sourceName = source.attributes.name ?? ''
    const copyName = uniqueCopyName(sourceName, rows.map((row) => row.name), 31)
    try {
      const copy = cloneElement(source)
      copy.attributes.name = copyName
      await unwrap(window.pa.executeRawApi({ action: 'set', xpath: BASE, element: serializeElement(copy) }))
      notify(isEnglish ? `SCEP configuration cloned to “${copyName}” (not yet committed).` : `已克隆 SCEP 配置为“${copyName}”（尚未提交）。`, 'success')
      reload()
    } catch (cloneError) {
      notify(`${isEnglish ? 'Clone failed: ' : '克隆失败：'}${messageOf(cloneError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'CA-IDENT Name', 'Server URL']
    const lines = rows.map((row) => [row.name, isEnglish ? 'Shared' : '共享', row.caIdentityName, row.serverUrl].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    downloadTextFile('scep-configurations.csv', [header.join(','), ...lines].join('\r\n'), 'text/csv;charset=utf-8')
  }
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || selectedEntries.length === 0 },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: () => void cloneSelected(), disabled: offline || selectedEntries.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  const challengeOptions: Array<{ value: ChallengeMode; label: string }> = [
    { value: 'none', label: isEnglish ? 'None' : '无' },
    { value: 'fixed', label: isEnglish ? 'Fixed' : '固定' },
    { value: 'dynamic', label: isEnglish ? 'Dynamic' : '动态' }
  ]
  const sanOptions: Array<{ value: SanType; label: string }> = [
    { value: 'none', label: isEnglish ? 'None' : '无' },
    { value: 'rfc822name', label: isEnglish ? 'Email' : '电子邮件' },
    { value: 'dnsname', label: isEnglish ? 'DNS' : 'DNS' },
    { value: 'uniform-resource-identifier', label: 'URI' }
  ]

  return (
    <div className="cwui-page cwui-scep-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：SCEP 编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load SCEP configurations: ' : 'SCEP 配置读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.key} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'SCEP Configuration' : 'SCEP 配置'}
          isEnglish={isEnglish}
          onCancel={closeEditor}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
          width={800}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-scep-name" className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <fieldset className="cwui-fieldset">
              <legend>{isEnglish ? 'One Time Password (Challenge)' : '一次性密码（Challenge）'}</legend>
              <CwFormRow label={isEnglish ? 'SCEP Challenge' : 'SCEP Challenge'}>
                <select id="cw-scep-challenge-mode" className="cwui-select" value={editor.challengeMode} onChange={(event) => updateEditor({ challengeMode: event.target.value as ChallengeMode })}>
                  {challengeOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </CwFormRow>
              {editor.challengeMode === 'fixed' ? (
                <CwFormRow label={isEnglish ? 'Challenge' : 'Challenge'}>
                  <input id="cw-scep-challenge-fixed" className="cwui-input" value={editor.challengeFixed} maxLength={1024} spellCheck={false} onChange={(event) => updateEditor({ challengeFixed: event.target.value })} />
                </CwFormRow>
              ) : null}
              {editor.challengeMode === 'dynamic' ? (
                <>
                  <CwFormRow label={isEnglish ? 'Server URL' : '服务器 URL'}>
                    <input id="cw-scep-otp-url" className="cwui-input" value={editor.otpServerUrl} maxLength={255} spellCheck={false} placeholder="https://" onChange={(event) => updateEditor({ otpServerUrl: event.target.value })} />
                  </CwFormRow>
                  <CwFormRow label={isEnglish ? 'Username' : '用户名'}>
                    <input id="cw-scep-otp-username" className="cwui-input" value={editor.otpUsername} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ otpUsername: event.target.value })} />
                  </CwFormRow>
                  <CwFormRow label={isEnglish ? 'Password' : '密码'}>
                    <input id="cw-scep-otp-password" type="password" className="cwui-input" value={editor.otpPassword} maxLength={255} autoComplete="new-password" onChange={(event) => updateEditor({ otpPassword: event.target.value })} />
                  </CwFormRow>
                </>
              ) : null}
            </fieldset>
            <fieldset className="cwui-fieldset">
              <legend>{isEnglish ? 'Configuration' : '配置'}</legend>
              <CwFormRow label={isEnglish ? 'Server URL' : '服务器 URL'}>
                <input id="cw-scep-url" className="cwui-input" value={editor.scepUrl} maxLength={255} spellCheck={false} placeholder="https://" onChange={(event) => updateEditor({ scepUrl: event.target.value })} />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'CA-IDENT Name' : 'CA-IDENT 名称'}>
                <input id="cw-scep-ca-identity" className="cwui-input" value={editor.caIdentityName} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ caIdentityName: event.target.value })} />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Subject' : '主题'}>
                <input id="cw-scep-subject" className="cwui-input" value={editor.subject} maxLength={1024} spellCheck={false} onChange={(event) => updateEditor({ subject: event.target.value })} />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Subject Alternative Name Type' : '主题备用名称类型'}>
                <select id="cw-scep-san-type" className="cwui-select" value={editor.sanType} onChange={(event) => updateEditor({ sanType: event.target.value as SanType })}>
                  {sanOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </CwFormRow>
              {editor.sanType !== 'none' ? (
                <CwFormRow label={isEnglish ? 'Subject Alternative Name' : '主题备用名称'}>
                  <input id="cw-scep-san-value" className="cwui-input" value={editor.sanValue} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ sanValue: event.target.value })} />
                </CwFormRow>
              ) : null}
              <fieldset className="cwui-fieldset">
                <legend>{isEnglish ? 'Cryptographic Settings' : '加密设置'}</legend>
                <CwFormRow label={isEnglish ? 'Number of Bits' : '位数'}>
                  <select id="cw-scep-bits" className="cwui-select" value={editor.bits} onChange={(event) => updateEditor({ bits: event.target.value })}>
                    <option value="">{isEnglish ? 'Select...' : '请选择...'}</option>
                    {[...new Set([...BITS, ...(editor.bits ? [editor.bits] : [])])].map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Digest for CSR' : 'CSR 摘要算法'}>
                  <select id="cw-scep-digest" className="cwui-select" value={editor.digest} onChange={(event) => updateEditor({ digest: event.target.value })}>
                    <option value="">{isEnglish ? 'Select...' : '请选择...'}</option>
                    {[...new Set([...DIGESTS, ...(editor.digest ? [editor.digest] : [])])].map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Use as digital signature' : '用作数字签名'}>
                  <label className="cwui-check"><input id="cw-scep-digital-signature" type="checkbox" checked={editor.useDigitalSignature} onChange={(event) => updateEditor({ useDigitalSignature: event.target.checked })} /><span>{isEnglish ? 'Use as digital signature' : '用作数字签名'}</span></label>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Use for key encipherment' : '用于密钥加密'}>
                  <label className="cwui-check"><input id="cw-scep-key-encipherment" type="checkbox" checked={editor.useKeyEncipherment} onChange={(event) => updateEditor({ useKeyEncipherment: event.target.checked })} /><span>{isEnglish ? 'Use for key encipherment' : '用于密钥加密'}</span></label>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'CA Certificate Fingerprint' : 'CA 证书指纹'}>
                  <input id="cw-scep-fingerprint" className="cwui-input" value={editor.fingerprint} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ fingerprint: event.target.value })} />
                </CwFormRow>
              </fieldset>
              <fieldset className="cwui-fieldset">
                <legend>{isEnglish ? 'SCEP Server SSL Authentication' : 'SCEP 服务器 SSL 身份验证'}</legend>
                <CwFormRow label={isEnglish ? 'CA Certificate' : 'CA 证书'}>
                  <select id="cw-scep-ca-cert" className="cwui-select" value={editor.caCert} onChange={(event) => updateEditor({ caCert: event.target.value })}>
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    {[...new Set([...(editor.caCert ? [editor.caCert] : []), ...certificates])].map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Client Certificate' : '客户端证书'}>
                  <select id="cw-scep-client-cert" className="cwui-select" value={editor.clientCert} onChange={(event) => updateEditor({ clientCert: event.target.value })}>
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    {[...new Set([...(editor.clientCert ? [editor.clientCert] : []), ...certificates])].map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </CwFormRow>
              </fieldset>
            </fieldset>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
