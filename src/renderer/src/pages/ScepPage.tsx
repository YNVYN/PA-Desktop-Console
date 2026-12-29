import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, FileDown, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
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
import './ScepPage.css'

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
  entry: XmlElement | null
}

const SAN_KEYS: SanType[] = ['rfc822name', 'dnsname', 'uniform-resource-identifier']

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

/**
 * Clone an existing union container so unknown children and attributes survive.
 * Only the known choice children are removed before the newly selected one is added.
 */
function containerFrom(
  previous: XmlElement | null | undefined,
  tag: string,
  knownTags: string[]
): XmlElement {
  const node = previous ? cloneElement(previous) : emptyElement(tag)
  node.children = node.children.filter((child) => !knownTags.includes(child.tag))
  node.text = ''
  return node
}

function defaultEditor(): Pick<
  ScepEditor,
  | 'challengeMode'
  | 'challengeFixed'
  | 'otpServerUrl'
  | 'otpUsername'
  | 'otpPassword'
  | 'scepUrl'
  | 'caIdentityName'
  | 'subject'
  | 'sanType'
  | 'sanValue'
  | 'bits'
  | 'digest'
  | 'useDigitalSignature'
  | 'useKeyEncipherment'
  | 'fingerprint'
  | 'caCert'
  | 'clientCert'
> {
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

function readScep(entry: XmlElement): Pick<
  ScepEditor,
  | 'challengeMode'
  | 'challengeFixed'
  | 'otpServerUrl'
  | 'otpUsername'
  | 'otpPassword'
  | 'scepUrl'
  | 'caIdentityName'
  | 'subject'
  | 'sanType'
  | 'sanValue'
  | 'bits'
  | 'digest'
  | 'useDigitalSignature'
  | 'useKeyEncipherment'
  | 'fingerprint'
  | 'caCert'
  | 'clientCert'
> {
  const challenge = childOf(entry, 'scep-challenge')
  let challengeMode: ChallengeMode = 'none'
  let challengeFixed = ''
  let otpServerUrl = ''
  let otpUsername = ''
  if (challenge) {
    if (childOf(challenge, 'fixed')) {
      challengeMode = 'fixed'
      challengeFixed = childOf(challenge, 'fixed')?.text?.trim() ?? ''
    } else if (childOf(challenge, 'dynamic')) {
      challengeMode = 'dynamic'
      const dynamic = childOf(challenge, 'dynamic')
      otpServerUrl = textOf(dynamic, 'otp-server-url')
      otpUsername = textOf(dynamic, 'username')
    }
  }
  const attributes = childOf(entry, 'certificate-attributes')
  let sanType: SanType = 'none'
  let sanValue = ''
  for (const key of SAN_KEYS) {
    if (childOf(attributes, key)) {
      sanType = key
      sanValue = childOf(attributes, key)?.text?.trim() ?? ''
      break
    }
  }
  const algorithm = childOf(entry, 'algorithm')
  const bits = textOf(childOf(algorithm, 'rsa'), 'rsa-nbits') || textOf(childOf(algorithm, 'ecdsa'), 'ecdsa-nbits')
  return {
    challengeMode,
    challengeFixed,
    otpServerUrl,
    otpUsername,
    otpPassword: '',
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

  const previousChallenge = childOf(entry, 'scep-challenge')
  const previousDynamic = childOf(previousChallenge, 'dynamic')
  const challenge = containerFrom(previousChallenge, 'scep-challenge', ['fixed', 'dynamic', 'none'])
  if (editor.challengeMode === 'fixed') {
    const fixed = emptyElement('fixed')
    fixed.text = editor.challengeFixed
    challenge.children.push(fixed)
  } else if (editor.challengeMode === 'dynamic') {
    const dynamic = containerFrom(previousDynamic, 'dynamic', ['otp-server-url', 'username', 'password'])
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
    } else {
      const previousPassword = childOf(previousDynamic, 'password')
      if (previousPassword) dynamic.children.push(cloneElement(previousPassword))
    }
    challenge.children.push(dynamic)
  } else {
    challenge.children.push(emptyElement('none'))
  }
  replaceChild(entry, 'scep-challenge', challenge)

  setText(entry, 'scep-url', editor.scepUrl)
  setText(entry, 'ca-identity-name', editor.caIdentityName)
  setText(entry, 'subject', editor.subject || 'CN=$USERNAME')

  if (editor.bits.trim()) {
    const algorithm = containerFrom(childOf(entry, 'algorithm'), 'algorithm', ['rsa', 'ecdsa'])
    const rsa = emptyElement('rsa')
    const nbits = emptyElement('rsa-nbits')
    nbits.text = editor.bits.trim()
    rsa.children.push(nbits)
    algorithm.children.push(rsa)
    replaceChild(entry, 'algorithm', algorithm)
  } else {
    removeChildren(entry, 'algorithm')
  }

  setText(entry, 'digest', editor.digest)

  if (editor.sanType !== 'none' && editor.sanValue.trim()) {
    const attributes = containerFrom(childOf(entry, 'certificate-attributes'), 'certificate-attributes', [
      ...SAN_KEYS,
      'none'
    ])
    const value = emptyElement(editor.sanType)
    value.text = editor.sanValue.trim()
    attributes.children.push(value)
    replaceChild(entry, 'certificate-attributes', attributes)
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
  if (
    editor.challengeMode === 'dynamic' &&
    editor.otpServerUrl.trim() &&
    !/^https:\/\/.+/.test(editor.otpServerUrl.trim())
  ) {
    return isEnglish ? 'OTP Server URL must start with https://.' : 'OTP 服务器 URL 必须以 https:// 开头。'
  }
  if (!editor.scepUrl.trim()) return isEnglish ? 'Server URL is required.' : '服务器 URL 为必填项。'
  if (!/^https:\/\/.+/.test(editor.scepUrl.trim())) {
    return isEnglish ? 'Server URL must start with https://.' : '服务器 URL 必须以 https:// 开头。'
  }
  if (!editor.caIdentityName.trim()) return isEnglish ? 'CA-IDENT Name is required.' : 'CA-IDENT 名称为必填项。'
  if (!editor.subject.trim()) return isEnglish ? 'Subject is required.' : '主题为必填项。'
  if (!editor.bits.trim()) return isEnglish ? 'Number of Bits is required.' : '位数（Number of Bits）为必填项。'
  if (!editor.digest.trim()) return isEnglish ? 'Digest for CSR is required.' : 'CSR 摘要算法为必填项。'
  return ''
}

function isNamedEntry(child: XmlElement): child is XmlElement {
  return child.tag === 'entry' && Boolean(child.attributes.name)
}

export function ScepPage(): JSX.Element {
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
        const emptyIfMissing = (failure: unknown): { raw: string } => {
          if (isMissingNodeError(failure)) return { raw: '' }
          throw failure
        }
        const [result, sharedCertResult, predefinedCertResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/shared/certificate' })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: '/config/predefined/certificate' })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        setEntries((parseConfigResponse(result.raw, STEPS)?.children ?? []).filter(isNamedEntry))
        const names = new Set<string>()
        for (const [raw, steps] of [
          [sharedCertResult.raw, SHARED_CERT_STEPS],
          [predefinedCertResult.raw, PREDEFINED_CERT_STEPS]
        ] as Array<[string, PathStep[]]>) {
          for (const child of parseConfigResponse(raw, steps)?.children ?? []) {
            if (child.tag === 'entry' && child.attributes.name) names.add(child.attributes.name)
          }
        }
        setCertificates([...names].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) {
          setEntries([])
        } else {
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

  const rows = useMemo<ScepRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return [...entries]
      .sort((left, right) =>
        (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
      )
      .map((entry) => {
        const data = readScep(entry)
        const name = entry.attributes.name ?? ''
        return { key: name, name, entry, caIdentityName: data.caIdentityName, serverUrl: data.scepUrl }
      })
      .filter(
        (row) =>
          !needle ||
          [row.name, row.caIdentityName, row.serverUrl, 'shared', isEnglish ? 'shared' : '共享']
            .join(' ')
            .toLowerCase()
            .includes(needle)
      )
  }, [entries, query, isEnglish])

  const selectedEntries = useMemo(
    () => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')),
    [entries, selectedKeys]
  )
  const allFilteredSelected = rows.length > 0 && rows.every((row) => selectedKeys.includes(row.key))

  const setAllSelected = (checked: boolean): void => {
    const visible = rows.map((row) => row.key)
    setSelectedKeys((current) =>
      checked ? [...new Set([...current, ...visible])] : current.filter((key) => !visible.includes(key))
    )
  }

  const setRowSelected = (key: string, checked: boolean): void => {
    setSelectedKeys((current) =>
      checked ? [...new Set([...current, key])] : current.filter((item) => item !== key)
    )
  }

  const openCreate = (): void => {
    if (offline) return
    setEditor({ isNew: true, originalName: '', name: '', ...defaultEditor(), entry: null })
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({
      isNew: false,
      originalName: name,
      name,
      ...readScep(entry),
      entry: cloneElement(entry)
    })
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }

  const updateEditor = (patch: Partial<ScepEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const validationError = validateScep(
      editor,
      isEnglish,
      entries.map((entry) => entry.attributes.name ?? '')
    )
    if (validationError) {
      setFormError(validationError)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyScep(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: BASE, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${BASE}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `SCEP configuration “${editor.name.trim()}” created (not yet committed).`
            : `已创建 SCEP 配置“${editor.name.trim()}”（尚未提交）。`
          : isEnglish
            ? `SCEP configuration “${editor.name.trim()}” saved (not yet committed).`
            : `已保存 SCEP 配置“${editor.name.trim()}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const deleteEntries = async (targets: XmlElement[]): Promise<void> => {
    if (offline || targets.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete SCEP Configuration' : '删除 SCEP 配置',
      message:
        targets.length === 1
          ? isEnglish
            ? `Delete SCEP configuration “${targets[0].attributes.name}”?`
            : `确定删除 SCEP 配置“${targets[0].attributes.name}”吗？`
          : isEnglish
            ? `Delete ${targets.length} selected SCEP configurations?`
            : `确定删除选中的 ${targets.length} 个 SCEP 配置吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of targets) {
        await unwrap(
          window.pa.executeRawApi({
            action: 'delete',
            xpath: `${BASE}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']`
          })
        )
      }
      notify(
        targets.length === 1
          ? isEnglish
            ? 'SCEP configuration deleted (not yet committed).'
            : '已删除 SCEP 配置（尚未提交）。'
          : isEnglish
            ? `${targets.length} SCEP configurations deleted (not yet committed).`
            : `已删除 ${targets.length} 个 SCEP 配置（尚未提交）。`,
        'success'
      )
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
    const copyName = uniqueCopyName(
      sourceName,
      entries.map((entry) => entry.attributes.name ?? ''),
      31
    )
    try {
      const copy = cloneElement(source)
      copy.attributes.name = copyName
      await unwrap(window.pa.executeRawApi({ action: 'set', xpath: BASE, element: serializeElement(copy) }))
      notify(
        isEnglish
          ? `SCEP configuration cloned to “${copyName}” (not yet committed).`
          : `已克隆 SCEP 配置为“${copyName}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (cloneError) {
      notify(`${isEnglish ? 'Clone failed: ' : '克隆失败：'}${messageOf(cloneError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'CA-IDENT Name', 'Server URL']
    const lines = rows.map((row) =>
      [row.name, isEnglish ? 'Shared' : '共享', row.caIdentityName, row.serverUrl]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    downloadTextFile(
      'scep-configurations.csv',
      [header.join(','), ...lines].join('\r\n'),
      'text/csv;charset=utf-8'
    )
  }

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

  const loadingState = loading && entries.length === 0 && !error

  return (
    <div className="page scep-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Certificate Management' : '设备 > 证书管理'}
        title={isEnglish ? 'SCEP' : 'SCEP'}
        description={
          isEnglish
            ? 'Configure SCEP enrollment profiles, including the challenge, CA identity, subject and key settings.'
            : '配置 SCEP 注册配置文件，包括 Challenge、CA 身份、主题与密钥设置。'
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
              onClick={openCreate}
              disabled={offline || loading}
            >
              {isEnglish ? 'Add' : '添加'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：SCEP 编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load SCEP configurations: ' : 'SCEP 配置读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search SCEP configurations...' : '搜索 SCEP 配置...'}
          />
          <div className="toolbar-meta">
            <span>{isEnglish ? `${rows.length} configuration(s)` : `共 ${rows.length} 条`}</span>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Plus size={26} />}
            title={
              query
                ? isEnglish
                  ? 'No matching SCEP configurations'
                  : '没有匹配的 SCEP 配置'
                : isEnglish
                  ? 'No SCEP configurations'
                  : '尚无 SCEP 配置'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Add a SCEP configuration to enroll certificates from a CA.'
                  : '添加 SCEP 配置以从 CA 注册证书。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>{isEnglish ? 'Clear search' : '清除搜索'}</Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={openCreate}
                  disabled={offline || loading}
                >
                  {isEnglish ? 'Add' : '添加'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="scep-selection-bar">
              <span>{isEnglish ? `${selectedEntries.length} selected` : `已选择 ${selectedEntries.length} 项`}</span>
              <div className="scep-selection-actions">
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Copy size={14} />}
                  onClick={() => void cloneSelected()}
                  disabled={offline || selectedEntries.length !== 1}
                >
                  {isEnglish ? 'Clone' : '克隆'}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  icon={<Trash2 size={14} />}
                  onClick={() => void deleteEntries(selectedEntries)}
                  disabled={offline || selectedEntries.length === 0}
                >
                  {isEnglish ? 'Delete' : '删除'}
                </Button>
                <Button size="sm" variant="ghost" icon={<FileDown size={14} />} onClick={exportCsv}>
                  PDF/CSV
                </Button>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 42 }}>
                      <Checkbox
                        checked={allFilteredSelected}
                        onChange={(event) => setAllSelected(event.target.checked)}
                        disabled={offline || loading}
                        aria-label={isEnglish ? 'Select all SCEP configurations' : '全选 SCEP 配置'}
                      />
                    </th>
                    <th style={{ width: '22%' }}>{isEnglish ? 'Name' : '名称'}</th>
                    <th style={{ width: '12%' }}>{isEnglish ? 'Location' : '位置'}</th>
                    <th style={{ width: '22%' }}>{isEnglish ? 'CA-IDENT Name' : 'CA-IDENT 名称'}</th>
                    <th>{isEnglish ? 'Server URL' : '服务器 URL'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <Checkbox
                          checked={selectedKeys.includes(row.key)}
                          onChange={(event) => setRowSelected(row.key, event.target.checked)}
                          disabled={offline || loading}
                          aria-label={isEnglish ? `Select ${row.name}` : `选择 ${row.name}`}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          onClick={() => openEdit(row.entry)}
                          disabled={loading}
                        >
                          {row.name}
                        </button>
                      </td>
                      <td>{isEnglish ? 'Shared' : '共享'}</td>
                      <td>{row.caIdentityName || '—'}</td>
                      <td>{row.serverUrl || '—'}</td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`}
                            onClick={() => openEdit(row.entry)}
                            disabled={loading}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`}
                            tone="danger"
                            onClick={() => void deleteEntries([row.entry])}
                            disabled={offline || loading}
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
          </>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? 'Add SCEP Configuration'
                : '添加 SCEP 配置'
              : isEnglish
                ? `Edit “${editor.name}”`
                : `编辑 SCEP 配置“${editor.name}”`
            : ''
        }
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={820}
        onClose={closeEditor}
        footer={
          editor ? (
            <div className="scep-footer">
              <Button variant="secondary" onClick={closeEditor} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                icon={<Plus size={15} />}
                loading={saving}
                disabled={saving || offline}
                onClick={() => void save()}
              >
                {isEnglish ? 'Save SCEP Configuration' : '保存 SCEP 配置'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="scep-editor">
            <section className="scep-section">
              <h3>{isEnglish ? 'Configuration' : '配置'}</h3>
              <div className="form-grid-2">
                <Field
                  label={isEnglish ? 'Name' : '名称'}
                  required
                  hint={isEnglish ? 'Up to 31 characters.' : '最多 31 个字符。'}
                >
                  <TextInput
                    value={editor.name}
                    disabled={!editor.isNew}
                    maxLength={31}
                    spellCheck={false}
                    autoComplete="off"
                    aria-label={isEnglish ? 'Name' : '名称'}
                    onChange={(event) => updateEditor({ name: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Server URL' : '服务器 URL'} required>
                  <TextInput
                    value={editor.scepUrl}
                    maxLength={255}
                    spellCheck={false}
                    placeholder="https://"
                    aria-label={isEnglish ? 'Server URL' : '服务器 URL'}
                    onChange={(event) => updateEditor({ scepUrl: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'CA-IDENT Name' : 'CA-IDENT 名称'} required>
                  <TextInput
                    value={editor.caIdentityName}
                    maxLength={255}
                    spellCheck={false}
                    aria-label={isEnglish ? 'CA-IDENT Name' : 'CA-IDENT 名称'}
                    onChange={(event) => updateEditor({ caIdentityName: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Subject' : '主题'} required>
                  <TextInput
                    value={editor.subject}
                    maxLength={1024}
                    spellCheck={false}
                    aria-label={isEnglish ? 'Subject' : '主题'}
                    onChange={(event) => updateEditor({ subject: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Subject Alternative Name Type' : '主题备用名称类型'}>
                  <SelectInput
                    value={editor.sanType}
                    aria-label={isEnglish ? 'Subject Alternative Name Type' : '主题备用名称类型'}
                    onChange={(event) => updateEditor({ sanType: event.target.value as SanType })}
                  >
                    {sanOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
                {editor.sanType !== 'none' ? (
                  <Field label={isEnglish ? 'Subject Alternative Name' : '主题备用名称'}>
                    <TextInput
                      value={editor.sanValue}
                      maxLength={255}
                      spellCheck={false}
                      aria-label={isEnglish ? 'Subject Alternative Name' : '主题备用名称'}
                      onChange={(event) => updateEditor({ sanValue: event.target.value })}
                    />
                  </Field>
                ) : null}
              </div>
            </section>

            <section className="scep-section">
              <h3>{isEnglish ? 'One Time Password (Challenge)' : '一次性密码（Challenge）'}</h3>
              <div className="form-grid-2">
                <Field label="SCEP Challenge">
                  <SelectInput
                    value={editor.challengeMode}
                    aria-label="SCEP Challenge"
                    onChange={(event) =>
                      updateEditor({ challengeMode: event.target.value as ChallengeMode })
                    }
                  >
                    {challengeOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
                {editor.challengeMode === 'fixed' ? (
                  <Field label={isEnglish ? 'Challenge' : 'Challenge'} required>
                    <TextInput
                      value={editor.challengeFixed}
                      maxLength={1024}
                      spellCheck={false}
                      aria-label={isEnglish ? 'Challenge' : 'Challenge'}
                      onChange={(event) => updateEditor({ challengeFixed: event.target.value })}
                    />
                  </Field>
                ) : null}
                {editor.challengeMode === 'dynamic' ? (
                  <>
                    <Field label={isEnglish ? 'Server URL' : '服务器 URL'}>
                      <TextInput
                        value={editor.otpServerUrl}
                        maxLength={255}
                        spellCheck={false}
                        placeholder="https://"
                        aria-label={isEnglish ? 'OTP Server URL' : 'OTP 服务器 URL'}
                        onChange={(event) => updateEditor({ otpServerUrl: event.target.value })}
                      />
                    </Field>
                    <Field label={isEnglish ? 'Username' : '用户名'}>
                      <TextInput
                        value={editor.otpUsername}
                        maxLength={255}
                        spellCheck={false}
                        aria-label={isEnglish ? 'Username' : '用户名'}
                        onChange={(event) => updateEditor({ otpUsername: event.target.value })}
                      />
                    </Field>
                    <Field
                      label={isEnglish ? 'Password' : '密码'}
                      hint={
                        isEnglish
                          ? 'Leave blank to keep the existing password when editing.'
                          : '编辑时留空将保留现有密码。'
                      }
                    >
                      <TextInput
                        type="password"
                        value={editor.otpPassword}
                        maxLength={255}
                        autoComplete="new-password"
                        aria-label={isEnglish ? 'Password' : '密码'}
                        onChange={(event) => updateEditor({ otpPassword: event.target.value })}
                      />
                    </Field>
                  </>
                ) : null}
              </div>
            </section>

            <section className="scep-section">
              <h3>{isEnglish ? 'Cryptographic Settings' : '加密设置'}</h3>
              <div className="form-grid-2">
                <Field label={isEnglish ? 'Number of Bits' : '位数'} required>
                  <SelectInput
                    value={editor.bits}
                    aria-label={isEnglish ? 'Number of Bits' : '位数'}
                    onChange={(event) => updateEditor({ bits: event.target.value })}
                  >
                    <option value="">{isEnglish ? 'Select...' : '请选择...'}</option>
                    {[...new Set([...BITS, ...(editor.bits ? [editor.bits] : [])])].map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Digest for CSR' : 'CSR 摘要算法'} required>
                  <SelectInput
                    value={editor.digest}
                    aria-label={isEnglish ? 'Digest for CSR' : 'CSR 摘要算法'}
                    onChange={(event) => updateEditor({ digest: event.target.value })}
                  >
                    <option value="">{isEnglish ? 'Select...' : '请选择...'}</option>
                    {[...new Set([...DIGESTS, ...(editor.digest ? [editor.digest] : [])])].map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'CA Certificate Fingerprint' : 'CA 证书指纹'}>
                  <TextInput
                    value={editor.fingerprint}
                    maxLength={255}
                    spellCheck={false}
                    aria-label={isEnglish ? 'CA Certificate Fingerprint' : 'CA 证书指纹'}
                    onChange={(event) => updateEditor({ fingerprint: event.target.value })}
                  />
                </Field>
              </div>
              <div className="scep-checks">
                <Checkbox
                  checked={editor.useDigitalSignature}
                  label={isEnglish ? 'Use as digital signature' : '用作数字签名'}
                  onChange={(event) => updateEditor({ useDigitalSignature: event.target.checked })}
                />
                <Checkbox
                  checked={editor.useKeyEncipherment}
                  label={isEnglish ? 'Use for key encipherment' : '用于密钥加密'}
                  onChange={(event) => updateEditor({ useKeyEncipherment: event.target.checked })}
                />
              </div>
            </section>

            <section className="scep-section">
              <h3>{isEnglish ? 'SCEP Server SSL Authentication' : 'SCEP 服务器 SSL 身份验证'}</h3>
              <div className="form-grid-2">
                <Field label={isEnglish ? 'CA Certificate' : 'CA 证书'}>
                  <SelectInput
                    value={editor.caCert}
                    aria-label={isEnglish ? 'CA Certificate' : 'CA 证书'}
                    onChange={(event) => updateEditor({ caCert: event.target.value })}
                  >
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    {[...new Set([...(editor.caCert ? [editor.caCert] : []), ...certificates])].map(
                      (name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      )
                    )}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Client Certificate' : '客户端证书'}>
                  <SelectInput
                    value={editor.clientCert}
                    aria-label={isEnglish ? 'Client Certificate' : '客户端证书'}
                    onChange={(event) => updateEditor({ clientCert: event.target.value })}
                  >
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    {[
                      ...new Set([...(editor.clientCert ? [editor.clientCert] : []), ...certificates])
                    ].map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
              </div>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
