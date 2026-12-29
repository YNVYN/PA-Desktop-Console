import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  FileDown,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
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
import { usePagedList } from '../lib/use-paged-list'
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
  Pagination,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './DecryptionProfilesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const PREDEFINED_XPATH = '/config/predefined/profiles/decryption'
const PREDEFINED_STEPS: PathStep[] = [
  { key: 'predefined' },
  { key: 'profiles' },
  { key: 'decryption' }
]

type DecryptionSource = 'vsys' | 'predefined'
type OuterTab = 'ssl' | 'nodecrypt' | 'ssh'
type SslTab = 'forward' | 'inbound' | 'protocol'

interface DecryptionRow {
  key: string
  source: DecryptionSource
  name: string
  location: string
  entry: XmlElement
}

interface DecryptionEditor {
  isNew: boolean
  originalName: string
  entry: XmlElement
}

interface CheckItem {
  path: string[]
  en: string
  zh: string
}

interface AlgorithmItem {
  tag: string
  label: string
  defaultOn: boolean
}

/* -------------------------------------------------------------------------- */
/* XML helpers                                                                */
/* -------------------------------------------------------------------------- */

function childOf(entry: XmlElement, ...path: string[]): XmlElement | null {
  let current: XmlElement | null = entry
  for (const tag of path) {
    current = current?.children.find((child) => child.tag === tag) ?? null
    if (!current) return null
  }
  return current
}

function entryText(entry: XmlElement, ...path: string[]): string {
  return childOf(entry, ...path)?.text?.trim() ?? ''
}

function entryBool(entry: XmlElement, ...path: string[]): boolean {
  return entryText(entry, ...path) === 'yes'
}

function ensureChildNode(parent: XmlElement, tag: string): XmlElement {
  const existing = parent.children.find((child) => child.tag === tag)
  if (existing) return existing
  const node = emptyElement(tag)
  parent.children.push(node)
  return node
}

function setLeafText(parent: XmlElement, tag: string, value: string): void {
  const trimmed = value.trim()
  const existing = parent.children.find((child) => child.tag === tag)
  if (!trimmed) {
    if (!existing) return
    if (existing.children.length === 0 && Object.keys(existing.attributes).length === 0) {
      parent.children = parent.children.filter((child) => child !== existing)
    } else {
      existing.text = ''
    }
    return
  }
  if (existing) {
    existing.text = trimmed
    return
  }
  const node = emptyElement(tag)
  node.text = trimmed
  parent.children.push(node)
}

function readDeepBool(entry: XmlElement, ...path: string[]): boolean {
  return entryText(entry, ...path) === 'yes'
}

function writeDeepBool(entry: XmlElement, value: boolean, ...path: string[]): XmlElement {
  const next = cloneElement(entry)
  let current = next
  for (const tag of path) current = ensureChildNode(current, tag)
  current.text = value ? 'yes' : 'no'
  return next
}

function writeDeepText(entry: XmlElement, value: string, ...path: string[]): XmlElement {
  const next = cloneElement(entry)
  let current = next
  for (let index = 0; index < path.length - 1; index += 1) {
    current = ensureChildNode(current, path[index])
  }
  setLeafText(current, path[path.length - 1], value)
  return next
}

/* -------------------------------------------------------------------------- */
/* Display values                                                             */
/* -------------------------------------------------------------------------- */

function anyFlag(entry: XmlElement, section: string, fields: string[]): string {
  return fields.some((field) => entryBool(entry, section, field)) ? '✓' : '—'
}

function algorithmList(
  entry: XmlElement,
  prefix: string,
  names: Array<[string, string]>
): string {
  const enabled = names
    .filter(([tag]) => entryBool(entry, 'ssl-protocol-settings', `${prefix}${tag}`))
    .map(([, label]) => label)
  return enabled.length > 0 ? enabled.join(', ') : '—'
}

function formatVersion(value: string): string {
  if (!value) return ''
  if (value === 'sslv3') return 'SSLv3'
  if (value.startsWith('tls1-')) return `TLSv1.${value.slice(5)}`
  return value
}

function versions(entry: XmlElement): string {
  const min = formatVersion(entryText(entry, 'ssl-protocol-settings', 'min-version'))
  const max = formatVersion(entryText(entry, 'ssl-protocol-settings', 'max-version'))
  if (!min && !max) return '—'
  return `${min || '—'} – ${max || '—'}`
}

function versionLabel(value: string): string {
  if (value === 'sslv3') return 'SSLv3.0'
  if (value === 'max') return 'Max'
  if (value.startsWith('tls1-')) return `TLSv1.${value.slice(5)}`
  return value
}

function withCurrent(current: string, options: readonly string[]): string[] {
  return [...new Set([...(current ? [current] : []), ...options])]
}

function withExtra(current: string, options: readonly string[]): string[] {
  return current && !options.includes(current) ? [...options, current] : [...options]
}

function forwardCertValue(entry: XmlElement): string {
  return anyFlag(entry, 'ssl-forward-proxy', [
    'block-expired-certificate',
    'block-untrusted-issuer',
    'block-unknown-cert'
  ])
}

function forwardUnsupportedValue(entry: XmlElement): string {
  return anyFlag(entry, 'ssl-forward-proxy', [
    'block-unsupported-version',
    'block-unsupported-cipher'
  ])
}

function forwardFailureValue(entry: XmlElement): string {
  return anyFlag(entry, 'ssl-forward-proxy', [
    'block-if-no-resource',
    'block-if-hsm-unavailable',
    'block-timeout-cert'
  ])
}

function inboundUnsupportedValue(entry: XmlElement): string {
  return anyFlag(entry, 'ssl-inbound-proxy', [
    'block-unsupported-version',
    'block-unsupported-cipher'
  ])
}

function inboundFailureValue(entry: XmlElement): string {
  return anyFlag(entry, 'ssl-inbound-proxy', [
    'block-if-no-resource',
    'block-if-hsm-unavailable'
  ])
}

function keyExchangeValue(entry: XmlElement): string {
  return algorithmList(entry, 'keyxchg-algo-', [
    ['rsa', 'RSA'],
    ['dhe', 'DHE'],
    ['ecdhe', 'ECDHE']
  ])
}

function encryptionValue(entry: XmlElement): string {
  return algorithmList(entry, 'enc-algo-', [
    ['3des', '3DES'],
    ['rc4', 'RC4'],
    ['aes-128-cbc', 'AES128-CBC'],
    ['aes-256-cbc', 'AES256-CBC'],
    ['aes-128-gcm', 'AES128-GCM'],
    ['aes-256-gcm', 'AES256-GCM'],
    ['chacha20-poly1305', 'CHACHA20-POLY1305']
  ])
}

function authenticationValue(entry: XmlElement): string {
  return algorithmList(entry, 'auth-algo-', [
    ['md5', 'MD5'],
    ['sha1', 'SHA1'],
    ['sha256', 'SHA256'],
    ['sha384', 'SHA384']
  ])
}

function noDecryptCertValue(entry: XmlElement): string {
  return anyFlag(entry, 'ssl-no-proxy', [
    'block-expired-certificate',
    'block-untrusted-issuer'
  ])
}

function sshChecksValue(entry: XmlElement): string {
  return anyFlag(entry, 'ssh-proxy', [
    'block-unsupported-version',
    'block-unsupported-alg',
    'block-ssh-errors',
    'block-if-no-resource'
  ])
}

function decryptionSearchText(row: DecryptionRow): string {
  return [
    row.name,
    row.location,
    forwardCertValue(row.entry),
    forwardUnsupportedValue(row.entry),
    forwardFailureValue(row.entry),
    inboundUnsupportedValue(row.entry),
    inboundFailureValue(row.entry),
    keyExchangeValue(row.entry),
    versions(row.entry),
    encryptionValue(row.entry),
    authenticationValue(row.entry),
    noDecryptCertValue(row.entry),
    '—',
    '—',
    sshChecksValue(row.entry)
  ].join(' ')
}

function decryptionCsvColumns(
  isEnglish: boolean
): Array<{ header: string; value: (row: DecryptionRow) => string }> {
  return [
    { header: isEnglish ? 'Name' : '名称', value: (row) => row.name },
    { header: isEnglish ? 'Location' : '位置', value: (row) => row.location },
    {
      header: isEnglish ? 'Server Certificate Verification' : '服务器证书验证',
      value: (row) => forwardCertValue(row.entry)
    },
    {
      header: isEnglish ? 'Unsupported Mode Checks' : '不支持模式检查',
      value: (row) => forwardUnsupportedValue(row.entry)
    },
    {
      header: isEnglish ? 'Failure Checks' : '失败检查',
      value: (row) => forwardFailureValue(row.entry)
    },
    {
      header: isEnglish ? 'Unsupported Mode Checks' : '不支持模式检查',
      value: (row) => inboundUnsupportedValue(row.entry)
    },
    {
      header: isEnglish ? 'Failure Checks' : '失败检查',
      value: (row) => inboundFailureValue(row.entry)
    },
    {
      header: isEnglish ? 'Key Exchange Algorithms' : '密钥交换算法',
      value: (row) => keyExchangeValue(row.entry)
    },
    {
      header: isEnglish ? 'Protocol Versions' : '协议版本',
      value: (row) => versions(row.entry)
    },
    {
      header: isEnglish ? 'Encryption Algorithms' : '加密算法',
      value: (row) => encryptionValue(row.entry)
    },
    {
      header: isEnglish ? 'Authentication Algorithms' : '认证算法',
      value: (row) => authenticationValue(row.entry)
    },
    {
      header: isEnglish ? 'Server Certificate Verification' : '服务器证书验证',
      value: (row) => noDecryptCertValue(row.entry)
    },
    { header: isEnglish ? 'Unsupported Mode Checks' : '不支持模式检查', value: () => '—' },
    { header: isEnglish ? 'Failure Checks' : '失败检查', value: () => '—' },
    { header: isEnglish ? 'Checks' : '检查', value: (row) => sshChecksValue(row.entry) }
  ]
}

function downloadCsv(filename: string, header: string[], rows: string[][]): void {
  const quote = (value: string): string => `"${value.replace(/"/g, '""')}"`
  const lines = rows.map((row) => row.map((cell) => quote(String(cell))).join(','))
  const blob = new Blob([[header.map(quote).join(','), ...lines].join('\r\n')], {
    type: 'text/csv;charset=utf-8'
  })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

function entryXPath(base: string, name: string): string {
  return `${base}/entry[@name='${name.replace(/'/g, '&apos;')}']`
}

/* -------------------------------------------------------------------------- */
/* Editor definitions                                                         */
/* -------------------------------------------------------------------------- */

const FORWARD_CERT_CHECKS: CheckItem[] = [
  {
    path: ['ssl-forward-proxy', 'block-expired-certificate'],
    en: 'Block sessions with expired certificates',
    zh: '阻止使用过期证书的会话'
  },
  {
    path: ['ssl-forward-proxy', 'block-untrusted-issuer'],
    en: 'Block sessions with untrusted issuers',
    zh: '阻止使用不受信任颁发者的会话'
  },
  {
    path: ['ssl-forward-proxy', 'block-unknown-cert'],
    en: 'Block sessions with unknown certificate status',
    zh: '阻止证书状态未知的会话'
  },
  {
    path: ['ssl-forward-proxy', 'block-if-sni-mismatch'],
    en: 'Block sessions on SNI mismatch with Server Certificate (SAN/CN)',
    zh: '当 SNI 与服务器证书（SAN/CN）不匹配时阻止会话'
  },
  {
    path: ['ssl-forward-proxy', 'block-timeout-cert'],
    en: 'Block sessions on certificate status check timeout',
    zh: '证书状态检查超时时阻止会话'
  },
  {
    path: ['ssl-forward-proxy', 'restrict-cert-exts'],
    en: 'Restrict certificate extensions',
    zh: '限制证书扩展'
  },
  {
    path: ['ssl-forward-proxy', 'auto-include-altname'],
    en: "Append certificate's CN value to SAN extension",
    zh: '将证书 CN 值追加到 SAN 扩展'
  },
  {
    path: ['ssl-forward-proxy', 'strip-alpn'],
    en: 'Strip ALPN',
    zh: '剥离 ALPN'
  }
]

const FORWARD_UNSUPPORTED_CHECKS: CheckItem[] = [
  {
    path: ['ssl-forward-proxy', 'block-unsupported-version'],
    en: 'Block sessions with unsupported versions',
    zh: '阻止使用不受支持版本的会话'
  },
  {
    path: ['ssl-forward-proxy', 'block-unsupported-cipher'],
    en: 'Block sessions with unsupported cipher suites',
    zh: '阻止使用不受支持密码套件的会话'
  },
  {
    path: ['ssl-forward-proxy', 'block-client-cert'],
    en: 'Block sessions with client authentication',
    zh: '阻止使用客户端认证的会话'
  }
]

const FORWARD_FAILURE_CHECKS: CheckItem[] = [
  {
    path: ['ssl-forward-proxy', 'block-if-no-resource'],
    en: 'Block sessions if resources not available',
    zh: '资源不可用时阻止会话'
  },
  {
    path: ['ssl-forward-proxy', 'block-if-hsm-unavailable'],
    en: 'Block sessions if HSM not available',
    zh: 'HSM 不可用时阻止会话'
  },
  {
    path: ['ssl-forward-proxy', 'block-tls13-downgrade-no-resource'],
    en: 'Block TLS 1.3 downgrade when no resource is available',
    zh: '资源不可用时阻止 TLS 1.3 降级'
  }
]

const INBOUND_UNSUPPORTED_CHECKS: CheckItem[] = [
  {
    path: ['ssl-inbound-proxy', 'block-unsupported-version'],
    en: 'Block sessions with unsupported versions',
    zh: '阻止使用不受支持版本的会话'
  },
  {
    path: ['ssl-inbound-proxy', 'block-unsupported-cipher'],
    en: 'Block sessions with unsupported cipher suites',
    zh: '阻止使用不受支持密码套件的会话'
  }
]

const INBOUND_FAILURE_CHECKS: CheckItem[] = [
  {
    path: ['ssl-inbound-proxy', 'block-if-no-resource'],
    en: 'Block sessions if resources not available',
    zh: '资源不可用时阻止会话'
  },
  {
    path: ['ssl-inbound-proxy', 'block-if-hsm-unavailable'],
    en: 'Block sessions if HSM not available',
    zh: 'HSM 不可用时阻止会话'
  },
  {
    path: ['ssl-inbound-proxy', 'block-tls13-downgrade-no-resource'],
    en: 'Block TLS 1.3 downgrade when no resource is available',
    zh: '资源不可用时阻止 TLS 1.3 降级'
  }
]

const NO_DECRYPT_CHECKS: CheckItem[] = [
  {
    path: ['ssl-no-proxy', 'block-expired-certificate'],
    en: 'Block sessions with expired certificates',
    zh: '阻止使用过期证书的会话'
  },
  {
    path: ['ssl-no-proxy', 'block-untrusted-issuer'],
    en: 'Block sessions with untrusted issuers',
    zh: '阻止使用不受信任颁发者的会话'
  }
]

const SSH_CHECKS: CheckItem[] = [
  {
    path: ['ssh-proxy', 'block-unsupported-version'],
    en: 'Block sessions with unsupported SSH versions',
    zh: '阻止使用不受支持 SSH 版本的会话'
  },
  {
    path: ['ssh-proxy', 'block-unsupported-alg'],
    en: 'Block sessions with unsupported SSH algorithms',
    zh: '阻止使用不受支持 SSH 算法的会话'
  },
  {
    path: ['ssh-proxy', 'block-ssh-errors'],
    en: 'Block sessions with SSH errors',
    zh: '阻止存在 SSH 错误的会话'
  },
  {
    path: ['ssh-proxy', 'block-if-no-resource'],
    en: 'Block sessions if resources not available',
    zh: '资源不可用时阻止会话'
  }
]

const PROTOCOL_KEYXCHG: AlgorithmItem[] = [
  { tag: 'keyxchg-algo-rsa', label: 'RSA', defaultOn: true },
  { tag: 'keyxchg-algo-dhe', label: 'DHE', defaultOn: true },
  { tag: 'keyxchg-algo-ecdhe', label: 'ECDHE', defaultOn: true }
]

const PROTOCOL_ENC: AlgorithmItem[] = [
  { tag: 'enc-algo-3des', label: '3DES', defaultOn: true },
  { tag: 'enc-algo-rc4', label: 'RC4', defaultOn: true },
  { tag: 'enc-algo-aes-128-cbc', label: 'AES128-CBC', defaultOn: true },
  { tag: 'enc-algo-aes-256-cbc', label: 'AES256-CBC', defaultOn: true },
  { tag: 'enc-algo-aes-128-gcm', label: 'AES128-GCM', defaultOn: true },
  { tag: 'enc-algo-aes-256-gcm', label: 'AES256-GCM', defaultOn: true },
  { tag: 'enc-algo-chacha20-poly1305', label: 'CHACHA20-POLY1305', defaultOn: true }
]

const PROTOCOL_AUTH: AlgorithmItem[] = [
  { tag: 'auth-algo-md5', label: 'MD5', defaultOn: false },
  { tag: 'auth-algo-sha1', label: 'SHA1', defaultOn: true },
  { tag: 'auth-algo-sha256', label: 'SHA256', defaultOn: true },
  { tag: 'auth-algo-sha384', label: 'SHA384', defaultOn: true }
]

const MIN_VERSIONS = ['sslv3', 'tls1-0', 'tls1-1', 'tls1-2', 'tls1-3']
const MAX_VERSIONS = [...MIN_VERSIONS, 'max']

async function loadDecryptionRows(
  xpath: string,
  pathSteps: PathStep[],
  source: DecryptionSource,
  location: string
): Promise<DecryptionRow[]> {
  try {
    const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath }))
    let node = parseConfigResponse(result.raw, pathSteps)
    if (!node && source === 'predefined') {
      // Some PAN-OS responses return the requested subtree at the result root.
      node = parseConfigResponse(result.raw, [{ key: 'decryption' }])
    }
    return (node?.children ?? [])
      .filter(
        (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
      )
      .map((entry) => ({
        key: `${source}:${entry.attributes.name ?? ''}`,
        source,
        name: entry.attributes.name ?? '',
        location,
        entry
      }))
  } catch (loadError) {
    if (isMissingNodeError(loadError)) return []
    throw loadError
  }
}

/* -------------------------------------------------------------------------- */
/* Page                                                                       */
/* -------------------------------------------------------------------------- */

export function DecryptionProfilesPage(): JSX.Element {
  const { language, offline, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'profiles' },
      { key: 'decryption' }
    ],
    [vsysName]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/profiles/decryption`

  const [entries, setEntries] = useState<DecryptionRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<DecryptionEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const [outerTab, setOuterTab] = useState<OuterTab>('ssl')
  const [sslTab, setSslTab] = useState<SslTab>('forward')

  const reload = useCallback((): void => {
    setReloadKey((value) => value + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const [custom, predefined] = await Promise.all([
          loadDecryptionRows(baseXPath, steps, 'vsys', vsysName),
          loadDecryptionRows(PREDEFINED_XPATH, PREDEFINED_STEPS, 'predefined', 'Predefined')
        ])
        if (cancelled) return
        setEntries([...custom, ...predefined])
      } catch (loadError) {
        if (cancelled) return
        setError(messageOf(loadError))
        setEntries([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [baseXPath, reloadKey, steps, vsysName])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = entries
      .slice()
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => decryptionSearchText(row).toLowerCase().includes(needle))
  }, [entries, query])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)

  const openCreate = (): void => {
    if (offline) return
    setOuterTab('ssl')
    setSslTab('forward')
    setEditor({ isNew: true, originalName: '', entry: emptyElement('entry', { name: '' }) })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (row: DecryptionRow): void => {
    if (offline || row.source !== 'vsys') return
    setOuterTab('ssl')
    setSslTab('forward')
    setEditor({ isNew: false, originalName: row.name, entry: cloneElement(row.entry) })
    setDirty(false)
    setFormError('')
  }

  const updateDraft = (updater: (current: XmlElement) => XmlElement): void => {
    setEditor((current) => (current ? { ...current, entry: updater(current.entry) } : current))
    setDirty(true)
    setFormError('')
  }

  const setDraftName = (name: string): void => {
    setEditor((current) =>
      current
        ? {
            ...current,
            entry: {
              ...current.entry,
              attributes: { ...current.entry.attributes, name }
            }
          }
        : current
    )
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this decryption profile will be lost on close.'
          : '当前解密配置文件的修改尚未保存，关闭后会丢失。',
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
    const name = (editor.entry.attributes.name ?? '').trim()
    setFormError('')
    if (!name) {
      setFormError(isEnglish ? 'Enter a profile name.' : '请输入配置文件名。')
      return
    }
    const isRename = !editor.isNew && name !== editor.originalName
    if ((editor.isNew || isRename) && entries.some((row) => row.name === name)) {
      setFormError(
        isEnglish ? 'A profile with this name already exists.' : '已存在同名配置文件。'
      )
      return
    }
    setSaving(true)
    try {
      const updated = cloneElement(editor.entry)
      updated.attributes.name = name
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(updated) }
            : {
                action: 'edit',
                xpath: entryXPath(baseXPath, editor.originalName),
                element: serializeElement(updated)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `Decryption profile “${name}” created (not yet committed).`
            : `已创建解密配置文件“${name}”（尚未提交）。`
          : isEnglish
            ? `Decryption profile “${name}” saved (not yet committed).`
            : `已保存解密配置文件“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setDirty(false)
      reload()
    } catch (saveError) {
      setFormError(
        `${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`
      )
    } finally {
      setSaving(false)
    }
  }

  const removeRow = async (row: DecryptionRow): Promise<void> => {
    if (offline || busy || row.source !== 'vsys') return
    const ok = await confirm({
      title: isEnglish ? 'Delete Decryption Profile' : '删除解密配置文件',
      message: isEnglish
        ? `Delete decryption profile “${row.name}”?`
        : `确定删除解密配置文件“${row.name}”吗？`,
      details: [
        isEnglish
          ? 'Deletion is written to the candidate configuration and takes effect after commit.'
          : '删除会写入候选配置，提交后生效。',
        isEnglish
          ? 'Decryption policies referencing this profile may be affected.'
          : '引用此配置的解密策略可能受到影响。'
      ],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    setBusy(true)
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: entryXPath(baseXPath, row.name)
        })
      )
      notify(
        isEnglish
          ? `Decryption profile “${row.name}” deleted (not yet committed).`
          : `已删除解密配置文件“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(
        `${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`,
        'error'
      )
    } finally {
      setBusy(false)
    }
  }

  const cloneRow = async (row: DecryptionRow): Promise<void> => {
    if (offline || busy || row.source !== 'vsys') return
    setBusy(true)
    try {
      const name = uniqueCopyName(
        row.name,
        entries.map((item) => item.name),
        63
      )
      const copy = cloneElement(row.entry)
      copy.attributes.name = name
      await unwrap(
        window.pa.executeRawApi({
          action: 'set',
          xpath: baseXPath,
          element: serializeElement(copy)
        })
      )
      notify(
        isEnglish
          ? `Decryption profile cloned as “${name}” (not yet committed).`
          : `已克隆解密配置文件为“${name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (cloneError) {
      notify(
        `${isEnglish ? 'Clone failed: ' : '克隆失败：'}${messageOf(cloneError)}`,
        'error'
      )
    } finally {
      setBusy(false)
    }
  }

  const exportCsv = (): void => {
    const columns = decryptionCsvColumns(isEnglish)
    downloadCsv(
      'decryption-profiles.csv',
      columns.map((column) => column.header),
      rows.map((row) => columns.map((column) => column.value(row)))
    )
  }

  const draft = editor?.entry ?? null

  const protocolSetting = (tag: string, fallback: boolean): boolean => {
    if (!draft) return fallback
    const node = childOf(draft, 'ssl-protocol-settings', tag)
    return node ? node.text?.trim() === 'yes' : fallback
  }

  const protocolText = (tag: string): string => {
    if (!draft) return ''
    return childOf(draft, 'ssl-protocol-settings', tag)?.text?.trim() ?? ''
  }

  const checkItem = (item: CheckItem): JSX.Element => (
    <Checkbox
      key={item.path.join('-')}
      checked={draft ? readDeepBool(draft, ...item.path) : false}
      label={isEnglish ? item.en : item.zh}
      onChange={(event) =>
        updateDraft((current) => writeDeepBool(current, event.target.checked, ...item.path))
      }
    />
  )

  const algorithmItem = (item: AlgorithmItem): JSX.Element => (
    <Checkbox
      key={item.tag}
      checked={protocolSetting(item.tag, item.defaultOn)}
      label={item.label}
      onChange={(event) =>
        updateDraft((current) =>
          writeDeepBool(current, event.target.checked, 'ssl-protocol-settings', item.tag)
        )
      }
    />
  )

  const title = editor
    ? editor.isNew
      ? isEnglish
        ? 'Add Decryption Profile'
        : '新建解密配置文件'
      : isEnglish
        ? `Edit “${editor.originalName}”`
        : `编辑解密配置文件“${editor.originalName}”`
    : ''

  const minValue = protocolText('min-version') || 'tls1-0'
  const maxValue = protocolText('max-version') || 'max'

  return (
    <div className="page dec-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Decryption' : '对象 > 解密'}
        title={isEnglish ? 'Decryption Profiles' : '解密配置文件'}
        description={
          isEnglish
            ? 'Configure SSL forward proxy, inbound inspection, protocol and SSH proxy settings.'
            : '配置 SSL 正向代理、入站检查、协议设置与 SSH 代理选项。'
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
              {isEnglish ? 'New Decryption Profile' : '新建解密配置文件'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load decryption profiles: ' : '解密配置文件读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link dec-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar dec-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search decryption profiles...' : '搜索解密配置文件...'}
          />
          <div className="toolbar-meta dec-toolbar-meta">
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${total} matched` : `筛选出 ${total} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${total} total` : `共 ${total} 条`}</span>
            )}
            <Button
              variant="secondary"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={rows.length === 0}
            >
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Lock size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching decryption profiles'
                  : '没有匹配的解密配置文件'
                : isEnglish
                  ? 'No decryption profiles yet'
                  : '还没有解密配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile for decryption policies to reference.'
                  : '创建解密配置文件，供解密策略引用。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={openCreate}
                  disabled={offline || loading}
                >
                  {isEnglish ? 'New Decryption Profile' : '新建解密配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table dec-table">
                <colgroup>
                  <col style={{ width: 170 }} />
                  <col style={{ width: 100 }} />
                  <col style={{ width: 150 }} />
                  <col style={{ width: 140 }} />
                  <col style={{ width: 130 }} />
                  <col style={{ width: 140 }} />
                  <col style={{ width: 130 }} />
                  <col style={{ width: 150 }} />
                  <col style={{ width: 130 }} />
                  <col style={{ width: 160 }} />
                  <col style={{ width: 150 }} />
                  <col style={{ width: 150 }} />
                  <col style={{ width: 130 }} />
                  <col style={{ width: 120 }} />
                  <col style={{ width: 100 }} />
                  <col style={{ width: 132 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th rowSpan={2}>{isEnglish ? 'Name' : '名称'}</th>
                    <th rowSpan={2}>{isEnglish ? 'Location' : '位置'}</th>
                    <th colSpan={3}>{isEnglish ? 'SSL Forward Proxy' : 'SSL 正向代理'}</th>
                    <th colSpan={2}>
                      {isEnglish ? 'SSL Inbound Inspection' : 'SSL 入站检查'}
                    </th>
                    <th colSpan={4}>
                      {isEnglish ? 'SSL Protocol Settings' : 'SSL 协议设置'}
                    </th>
                    <th colSpan={3}>{isEnglish ? 'No Decryption' : '不解密'}</th>
                    <th>{isEnglish ? 'SSH Proxy' : 'SSH 代理'}</th>
                    <th rowSpan={2} className="col-actions">
                      {isEnglish ? 'Actions' : '操作'}
                    </th>
                  </tr>
                  <tr>
                    <th>{isEnglish ? 'Server Certificate Verification' : '服务器证书验证'}</th>
                    <th>{isEnglish ? 'Unsupported Mode Checks' : '不支持模式检查'}</th>
                    <th>{isEnglish ? 'Failure Checks' : '失败检查'}</th>
                    <th>{isEnglish ? 'Unsupported Mode Checks' : '不支持模式检查'}</th>
                    <th>{isEnglish ? 'Failure Checks' : '失败检查'}</th>
                    <th>{isEnglish ? 'Key Exchange Algorithms' : '密钥交换算法'}</th>
                    <th>{isEnglish ? 'Protocol Versions' : '协议版本'}</th>
                    <th>{isEnglish ? 'Encryption Algorithms' : '加密算法'}</th>
                    <th>{isEnglish ? 'Authentication Algorithms' : '认证算法'}</th>
                    <th>{isEnglish ? 'Server Certificate Verification' : '服务器证书验证'}</th>
                    <th>{isEnglish ? 'Unsupported Mode Checks' : '不支持模式检查'}</th>
                    <th>{isEnglish ? 'Failure Checks' : '失败检查'}</th>
                    <th>{isEnglish ? 'Checks' : '检查'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.key}>
                      <td>
                        {row.source === 'vsys' && !offline ? (
                          <button
                            type="button"
                            className="link-cell"
                            title={row.name}
                            onClick={() => openEdit(row)}
                          >
                            {row.name}
                          </button>
                        ) : (
                          <strong>{row.name}</strong>
                        )}
                      </td>
                      <td>{row.location}</td>
                      <td>{forwardCertValue(row.entry)}</td>
                      <td>{forwardUnsupportedValue(row.entry)}</td>
                      <td>{forwardFailureValue(row.entry)}</td>
                      <td>{inboundUnsupportedValue(row.entry)}</td>
                      <td>{inboundFailureValue(row.entry)}</td>
                      <td>{keyExchangeValue(row.entry)}</td>
                      <td>{versions(row.entry)}</td>
                      <td>{encryptionValue(row.entry)}</td>
                      <td>{authenticationValue(row.entry)}</td>
                      <td>{noDecryptCertValue(row.entry)}</td>
                      <td>—</td>
                      <td>—</td>
                      <td>{sshChecksValue(row.entry)}</td>
                      <td className="col-actions">
                        {row.source === 'vsys' ? (
                          <div className="row-actions">
                            <IconButton
                              label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`}
                              onClick={() => openEdit(row)}
                              disabled={offline || loading}
                            >
                              <Pencil size={15} />
                            </IconButton>
                            <IconButton
                              label={isEnglish ? `Clone ${row.name}` : `克隆 ${row.name}`}
                              onClick={() => void cloneRow(row)}
                              disabled={offline || loading || busy}
                            >
                              <Copy size={15} />
                            </IconButton>
                            <IconButton
                              label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`}
                              tone="danger"
                              onClick={() => void removeRow(row)}
                              disabled={offline || loading || busy}
                            >
                              <Trash2 size={15} />
                            </IconButton>
                          </div>
                        ) : (
                          <Badge tone="neutral">{isEnglish ? 'Read-only' : '只读'}</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={title}
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={920}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <>
              <Button
                variant="secondary"
                onClick={() => void requestClose()}
                disabled={saving}
              >
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                loading={saving}
                disabled={saving || offline}
                onClick={() => void save()}
              >
                {isEnglish ? 'Save' : '保存'}
              </Button>
            </>
          ) : undefined
        }
      >
        {editor ? (
          <div className="dec-editor">
            <Field
              label={isEnglish ? 'Name' : '名称'}
              required
              hint={
                editor.isNew
                  ? isEnglish
                    ? 'Up to 63 characters.'
                    : '最多 63 个字符。'
                  : isEnglish
                    ? 'The name cannot be changed after creation.'
                    : '创建后名称不可修改。'
              }
            >
              <TextInput
                value={editor.entry.attributes.name ?? ''}
                disabled={!editor.isNew}
                maxLength={63}
                spellCheck={false}
                autoComplete="off"
                autoFocus={editor.isNew}
                onChange={(event) => setDraftName(event.target.value)}
              />
            </Field>

            <div
              className="segmented"
              role="tablist"
              aria-label={isEnglish ? 'Decryption profile sections' : '解密配置文件分区'}
            >
              <button
                type="button"
                role="tab"
                aria-selected={outerTab === 'ssl'}
                className={outerTab === 'ssl' ? 'is-active' : ''}
                onClick={() => setOuterTab('ssl')}
              >
                {isEnglish ? 'SSL Decryption' : 'SSL 解密'}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={outerTab === 'nodecrypt'}
                className={outerTab === 'nodecrypt' ? 'is-active' : ''}
                onClick={() => setOuterTab('nodecrypt')}
              >
                {isEnglish ? 'No Decryption' : '不解密'}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={outerTab === 'ssh'}
                className={outerTab === 'ssh' ? 'is-active' : ''}
                onClick={() => setOuterTab('ssh')}
              >
                {isEnglish ? 'SSH Proxy' : 'SSH 代理'}
              </button>
            </div>

            {outerTab === 'ssl' ? (
              <>
                <div
                  className="segmented"
                  role="tablist"
                  aria-label={isEnglish ? 'SSL decryption sections' : 'SSL 解密分区'}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sslTab === 'forward'}
                    className={sslTab === 'forward' ? 'is-active' : ''}
                    onClick={() => setSslTab('forward')}
                  >
                    {isEnglish ? 'SSL Forward Proxy' : 'SSL 正向代理'}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sslTab === 'inbound'}
                    className={sslTab === 'inbound' ? 'is-active' : ''}
                    onClick={() => setSslTab('inbound')}
                  >
                    {isEnglish ? 'SSL Inbound Inspection' : 'SSL 入站检查'}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sslTab === 'protocol'}
                    className={sslTab === 'protocol' ? 'is-active' : ''}
                    onClick={() => setSslTab('protocol')}
                  >
                    {isEnglish ? 'SSL Protocol Settings' : 'SSL 协议设置'}
                  </button>
                </div>

                {sslTab === 'forward' ? (
                  <div className="dec-columns">
                    <section className="dec-section">
                      <h3>
                        {isEnglish ? 'Server Certificate Verification' : '服务器证书验证'}
                      </h3>
                      <div className="dec-checks">
                        {FORWARD_CERT_CHECKS.map(checkItem)}
                      </div>
                    </section>
                    <div className="dec-stack">
                      <section className="dec-section">
                        <h3>{isEnglish ? 'Unsupported Mode Checks' : '不支持模式检查'}</h3>
                        <div className="dec-checks">
                          {FORWARD_UNSUPPORTED_CHECKS.map(checkItem)}
                        </div>
                      </section>
                      <section className="dec-section">
                        <h3>{isEnglish ? 'Failure Checks' : '失败检查'}</h3>
                        <div className="dec-checks">
                          {FORWARD_FAILURE_CHECKS.map(checkItem)}
                        </div>
                      </section>
                    </div>
                  </div>
                ) : null}

                {sslTab === 'inbound' ? (
                  <div className="dec-columns">
                    <section className="dec-section">
                      <h3>{isEnglish ? 'Unsupported Mode Checks' : '不支持模式检查'}</h3>
                      <div className="dec-checks">
                        {INBOUND_UNSUPPORTED_CHECKS.map(checkItem)}
                      </div>
                    </section>
                    <section className="dec-section">
                      <h3>{isEnglish ? 'Failure Checks' : '失败检查'}</h3>
                      <div className="dec-checks">
                        {INBOUND_FAILURE_CHECKS.map(checkItem)}
                      </div>
                    </section>
                  </div>
                ) : null}

                {sslTab === 'protocol' ? (
                  <div className="dec-protocol">
                    <div className="dec-version-grid">
                      <Field label={isEnglish ? 'Min Version' : '最低版本'}>
                        <SelectInput
                          value={minValue}
                          onChange={(event) =>
                            updateDraft((current) =>
                              writeDeepText(
                                current,
                                event.target.value,
                                'ssl-protocol-settings',
                                'min-version'
                              )
                            )
                          }
                        >
                          {withExtra(minValue, MIN_VERSIONS).map((value) => (
                            <option key={value} value={value}>
                              {versionLabel(value)}
                            </option>
                          ))}
                        </SelectInput>
                      </Field>
                      <Field label={isEnglish ? 'Max Version' : '最高版本'}>
                        <SelectInput
                          value={maxValue}
                          onChange={(event) =>
                            updateDraft((current) =>
                              writeDeepText(
                                current,
                                event.target.value,
                                'ssl-protocol-settings',
                                'max-version'
                              )
                            )
                          }
                        >
                          {withExtra(maxValue, MAX_VERSIONS).map((value) => (
                            <option key={value} value={value}>
                              {versionLabel(value)}
                            </option>
                          ))}
                        </SelectInput>
                      </Field>
                    </div>
                    <section className="dec-section">
                      <h3>{isEnglish ? 'Key Exchange Algorithms' : '密钥交换算法'}</h3>
                      <div className="dec-checks dec-checks-inline">
                        {PROTOCOL_KEYXCHG.map(algorithmItem)}
                      </div>
                    </section>
                    <section className="dec-section">
                      <h3>{isEnglish ? 'Encryption Algorithms' : '加密算法'}</h3>
                      <div className="dec-checks dec-checks-inline">
                        {PROTOCOL_ENC.map(algorithmItem)}
                      </div>
                    </section>
                    <section className="dec-section">
                      <h3>{isEnglish ? 'Authentication Algorithms' : '认证算法'}</h3>
                      <div className="dec-checks dec-checks-inline">
                        {PROTOCOL_AUTH.map(algorithmItem)}
                      </div>
                    </section>
                  </div>
                ) : null}
              </>
            ) : null}

            {outerTab === 'nodecrypt' ? (
              <div className="dec-columns">
                <section className="dec-section">
                  <h3>{isEnglish ? 'Server Certificate Verification' : '服务器证书验证'}</h3>
                  <div className="dec-checks">{NO_DECRYPT_CHECKS.map(checkItem)}</div>
                </section>
              </div>
            ) : null}

            {outerTab === 'ssh' ? (
              <div className="dec-columns">
                <section className="dec-section">
                  <h3>{isEnglish ? 'Checks' : '检查'}</h3>
                  <div className="dec-checks">{SSH_CHECKS.map(checkItem)}</div>
                </section>
              </div>
            ) : null}

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <p className="dec-note">
              {isEnglish
                ? 'Only the candidate configuration is changed; commit to apply.'
                : '仅写入候选配置，需提交后生效。'}
            </p>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
