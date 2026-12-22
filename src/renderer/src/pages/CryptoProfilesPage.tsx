import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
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
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './CryptoProfilesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
type CryptoKind = 'ike' | 'ipsec'
type LifetimeUnit = 'seconds' | 'minutes' | 'hours' | 'days'
type LifeSizeUnit = 'kb' | 'mb' | 'gb' | 'tb'
type IpsecMode = 'esp' | 'ah'

interface CryptoEditor {
  isNew: boolean
  originalName: string
  name: string
  mode: IpsecMode
  encryption: string[]
  hashes: string[]
  dhGroups: string[]
  dhGroup: string
  lifetimeValue: string
  lifetimeUnit: LifetimeUnit
  authMultiple: string
  lifesizeEnabled: boolean
  lifesizeValue: string
  lifesizeUnit: LifeSizeUnit
  entry: XmlElement | null
}

const ENCRYPTION_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'aes-256-gcm', label: 'AES-256-GCM' },
  { value: 'aes-128-gcm', label: 'AES-128-GCM' },
  { value: 'aes-256-cbc', label: 'AES-256-CBC' },
  { value: 'aes-192-cbc', label: 'AES-192-CBC' },
  { value: 'aes-128-cbc', label: 'AES-128-CBC' },
  { value: '3des', label: '3DES' }
]

const IPSEC_ENCRYPTION_OPTIONS: Array<{ value: string; label: string }> = [
  ...ENCRYPTION_OPTIONS,
  { value: 'null', label: 'NULL（仅认证）' }
]

const IKE_HASH_OPTIONS: Array<{ value: string; label: string; labelEn: string }> = [
  { value: 'sha256', label: 'SHA256', labelEn: 'SHA256' },
  { value: 'sha384', label: 'SHA384', labelEn: 'SHA384' },
  { value: 'sha512', label: 'SHA512', labelEn: 'SHA512' },
  { value: 'sha1', label: 'SHA1', labelEn: 'SHA1' },
  { value: 'md5', label: 'MD5', labelEn: 'MD5' },
  { value: 'non-auth', label: '不认证（AES-GCM）', labelEn: 'Non-Auth (AES-GCM)' }
]

const IPSEC_AUTH_OPTIONS: Array<{ value: string; label: string; labelEn: string }> = [
  { value: 'sha256', label: 'SHA256', labelEn: 'SHA256' },
  { value: 'sha384', label: 'SHA384', labelEn: 'SHA384' },
  { value: 'sha512', label: 'SHA512', labelEn: 'SHA512' },
  { value: 'sha1', label: 'SHA1', labelEn: 'SHA1' },
  { value: 'md5', label: 'MD5', labelEn: 'MD5' },
  { value: 'none', label: '无（AES-GCM）', labelEn: 'None (AES-GCM)' }
]

const DH_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'group14', label: 'Group 14（2048-bit）' },
  { value: 'group19', label: 'Group 19（256-bit ECP）' },
  { value: 'group20', label: 'Group 20（384-bit ECP）' },
  { value: 'group21', label: 'Group 21（521-bit ECP）' },
  { value: 'group16', label: 'Group 16（4096-bit）' },
  { value: 'group15', label: 'Group 15（3072-bit）' },
  { value: 'group5', label: 'Group 5（1536-bit）' },
  { value: 'group2', label: 'Group 2（1024-bit）' },
  { value: 'group1', label: 'Group 1（768-bit）' }
]

const IPSEC_DH_OPTIONS: Array<{ value: string; label: string; labelEn: string }> = [
  { value: 'no-pfs', label: '不启用 PFS', labelEn: 'No PFS' },
  ...DH_OPTIONS.map((item) => ({ ...item, labelEn: item.label.replace('（', ' (').replace('）', ')') }))
]

const LIFETIME_UNITS: Array<{ value: LifetimeUnit; label: string; labelEn: string }> = [
  { value: 'seconds', label: '秒', labelEn: 'Seconds' },
  { value: 'minutes', label: '分钟', labelEn: 'Minutes' },
  { value: 'hours', label: '小时', labelEn: 'Hours' },
  { value: 'days', label: '天', labelEn: 'Days' }
]

const LIFESIZE_UNITS: Array<{ value: LifeSizeUnit; label: string; labelEn: string }> = [
  { value: 'kb', label: 'KB', labelEn: 'KB' },
  { value: 'mb', label: 'MB', labelEn: 'MB' },
  { value: 'gb', label: 'GB', labelEn: 'GB' },
  { value: 'tb', label: 'TB', labelEn: 'TB' }
]

const LIFETIME_LIMITS: Record<LifetimeUnit, { min: number; max: number }> = {
  seconds: { min: 180, max: 65535 },
  minutes: { min: 3, max: 65535 },
  hours: { min: 1, max: 65535 },
  days: { min: 1, max: 365 }
}

const IPSEC_MODES: Array<{ id: IpsecMode; label: string; labelEn: string; hint: string; hintEn: string }> = [
  { id: 'esp', label: 'ESP（加密 + 认证）', labelEn: 'ESP (Encrypt + Authenticate)', hint: '最常用；提供加密与完整性保护。', hintEn: 'Most common; provides encryption and integrity.' },
  { id: 'ah', label: 'AH（仅认证）', labelEn: 'AH (Authentication only)', hint: '仅完整性认证，不加密负载。', hintEn: 'Integrity only; payload is not encrypted.' }
]

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function setText(parent: XmlElement, tag: string, value: string): void {
  removeChildren(parent, tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function members(node: XmlElement | null): string[] {
  return (node?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readLifetime(entry: XmlElement, fallback: { value: string; unit: LifetimeUnit }): { value: string; unit: LifetimeUnit } {
  const node = childOf(entry, 'lifetime')
  if (!node) return fallback
  for (const unit of ['seconds', 'minutes', 'hours', 'days'] as LifetimeUnit[]) {
    const value = readText(node, unit)
    if (value) return { value, unit }
  }
  return fallback
}

function readLifesize(entry: XmlElement): { enabled: boolean; value: string; unit: LifeSizeUnit } {
  const node = childOf(entry, 'lifesize')
  if (!node) return { enabled: false, value: '1024', unit: 'mb' }
  for (const unit of ['kb', 'mb', 'gb', 'tb'] as LifeSizeUnit[]) {
    const value = readText(node, unit)
    if (value) return { enabled: true, value, unit }
  }
  return { enabled: false, value: '1024', unit: 'mb' }
}

function readEditor(entry: XmlElement, kind: CryptoKind): Omit<CryptoEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  if (kind === 'ike') {
    const lifetime = readLifetime(entry, { value: '8', unit: 'hours' })
    return {
      mode: 'esp',
      encryption: members(childOf(entry, 'encryption')),
      hashes: members(childOf(entry, 'hash')),
      dhGroups: members(childOf(entry, 'dh-group')),
      dhGroup: 'group2',
      lifetimeValue: lifetime.value,
      lifetimeUnit: lifetime.unit,
      authMultiple: readText(entry, 'authentication-multiple') || '0',
      lifesizeEnabled: false,
      lifesizeValue: '1024',
      lifesizeUnit: 'mb'
    }
  }
  const ah = childOf(entry, 'ah')
  const mode: IpsecMode = ah ? 'ah' : 'esp'
  const body = ah ?? childOf(entry, 'esp')
  const lifetime = readLifetime(entry, { value: '1', unit: 'hours' })
  const lifesize = readLifesize(entry)
  return {
    mode,
    encryption: mode === 'esp' ? members(childOf(body, 'encryption')) : [],
    hashes: members(childOf(body, 'authentication')),
    dhGroups: [],
    dhGroup: readText(entry, 'dh-group') || 'group2',
    lifetimeValue: lifetime.value,
    lifetimeUnit: lifetime.unit,
    authMultiple: '0',
    lifesizeEnabled: lifesize.enabled,
    lifesizeValue: lifesize.value,
    lifesizeUnit: lifesize.unit
  }
}

function defaultEditor(kind: CryptoKind): Omit<CryptoEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  return {
    mode: 'esp',
    encryption: kind === 'ipsec' ? ['aes-128-cbc'] : ['aes-128-cbc'],
    hashes: ['sha1'],
    dhGroups: ['group2'],
    dhGroup: 'group2',
    lifetimeValue: kind === 'ike' ? '8' : '1',
    lifetimeUnit: 'hours',
    authMultiple: '0',
    lifesizeEnabled: false,
    lifesizeValue: '1024',
    lifesizeUnit: 'mb'
  }
}

function memberArray(tag: string, values: string[]): XmlElement {
  const node = emptyElement(tag)
  for (const value of values) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  return node
}

function applyEditor(editor: CryptoEditor, kind: CryptoKind): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  if (kind === 'ike') {
    removeChildren(entry, 'encryption')
    removeChildren(entry, 'hash')
    removeChildren(entry, 'dh-group')
    removeChildren(entry, 'lifetime')
    removeChildren(entry, 'authentication-multiple')
    entry.children.push(memberArray('encryption', editor.encryption))
    entry.children.push(memberArray('hash', editor.hashes))
    entry.children.push(memberArray('dh-group', editor.dhGroups))
    const lifetime = emptyElement('lifetime')
    setText(lifetime, editor.lifetimeUnit, editor.lifetimeValue.trim())
    entry.children.push(lifetime)
    if (editor.authMultiple.trim() !== '0') setText(entry, 'authentication-multiple', editor.authMultiple.trim())
    return entry
  }
  removeChildren(entry, 'esp')
  removeChildren(entry, 'ah')
  removeChildren(entry, 'dh-group')
  removeChildren(entry, 'lifetime')
  removeChildren(entry, 'lifesize')
  const body = emptyElement(editor.mode)
  if (editor.mode === 'esp') body.children.push(memberArray('encryption', editor.encryption))
  body.children.push(memberArray('authentication', editor.hashes))
  entry.children.push(body)
  setText(entry, 'dh-group', editor.dhGroup)
  const lifetime = emptyElement('lifetime')
  setText(lifetime, editor.lifetimeUnit, editor.lifetimeValue.trim())
  entry.children.push(lifetime)
  if (editor.lifesizeEnabled) {
    const lifesize = emptyElement('lifesize')
    setText(lifesize, editor.lifesizeUnit, editor.lifesizeValue.trim())
    entry.children.push(lifesize)
  }
  return entry
}

function CryptoProfilesPage({ kind }: { kind: CryptoKind }): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const isIke = kind === 'ike'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'ike' },
      { key: 'crypto-profiles' },
      { key: isIke ? 'ike-crypto-profiles' : 'ipsec-crypto-profiles' }
    ],
    [isIke]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/ike/crypto-profiles/${isIke ? 'ike-crypto-profiles' : 'ipsec-crypto-profiles'}`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<CryptoEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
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
  }, [baseXPath, reloadKey, steps])

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const data = readEditor(entry, kind)
      return [
        entry.attributes.name ?? '',
        ...data.encryption,
        ...data.hashes,
        ...data.dhGroups,
        data.dhGroup,
        data.lifetimeUnit
      ].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, kind, query])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultEditor(kind), entry: null })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, ...readEditor(entry, kind), entry: cloneElement(entry) })
    setDirty(false)
    setFormError('')
  }

  const copyEntry = (entry: XmlElement): void => {
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 31)
    setEditor({ isNew: true, originalName: '', name, ...readEditor(entry, kind), entry: null })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<CryptoEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const toggleValue = (field: 'encryption' | 'hashes' | 'dhGroups', value: string, checked: boolean): void => {
    if (!editor) return
    const current = editor[field]
    updateEditor({ [field]: checked ? [...new Set([...current, value])] : current.filter((item) => item !== value) } as Partial<CryptoEditor>)
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? `Changes to this ${isIke ? 'IKE' : 'IPSec'} crypto profile will be lost on close.` : `当前 ${isIke ? 'IKE' : 'IPSec'} 加密配置文件的修改尚未保存，关闭后会丢失。`,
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
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a profile name.' : '请输入配置文件名称。')
      return
    }
    if (!/^[A-Za-z][A-Za-z0-9._-]*$/.test(name) || name.length > 31) {
      setFormError(isEnglish ? 'Profile name must start with a letter and contain 1–31 letters, numbers, dots, underscores or hyphens.' : '配置文件名称需以字母开头，1–31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A profile with this name already exists.' : '已存在同名配置文件。')
      return
    }
    if ((isIke || editor.mode === 'esp') && editor.encryption.length === 0) {
      setFormError(isEnglish ? 'Select at least one encryption algorithm.' : '请至少选择一种加密算法。')
      return
    }
    if (editor.hashes.length === 0) {
      setFormError(isEnglish ? (isIke ? 'Select at least one hash algorithm.' : 'Select at least one authentication algorithm.') : (isIke ? '请至少选择一种哈希算法。' : '请至少选择一种认证算法。'))
      return
    }
    if (isIke) {
      if (editor.dhGroups.length === 0) {
        setFormError(isEnglish ? 'Select at least one DH group.' : '请至少选择一个 DH 组。')
        return
      }
      if (!/^\d+$/.test(editor.authMultiple.trim()) || Number(editor.authMultiple) < 0 || Number(editor.authMultiple) > 50) {
        setFormError(isEnglish ? 'Reauthentication multiple must be an integer between 0 and 50.' : '重新认证倍数必须是 0–50 的整数。')
        return
      }
    } else if (!IPSEC_DH_OPTIONS.some((item) => item.value === editor.dhGroup)) {
      setFormError(isEnglish ? 'Select a valid PFS DH group.' : '请选择有效的 PFS DH 组。')
      return
    }
    const limits = LIFETIME_LIMITS[editor.lifetimeUnit]
    if (!/^\d+$/.test(editor.lifetimeValue.trim()) || Number(editor.lifetimeValue) < limits.min || Number(editor.lifetimeValue) > limits.max) {
      const unitLabel = isEnglish ? LIFETIME_UNITS.find((item) => item.value === editor.lifetimeUnit)?.labelEn ?? editor.lifetimeUnit : LIFETIME_UNITS.find((item) => item.value === editor.lifetimeUnit)?.label ?? editor.lifetimeUnit
      setFormError(isEnglish ? `Lifetime must be between ${limits.min} and ${limits.max} ${unitLabel.toLowerCase()}.` : `生命周期需为 ${limits.min}–${limits.max} ${unitLabel}。`)
      return
    }
    if (!isIke && editor.lifesizeEnabled) {
      if (!/^\d+$/.test(editor.lifesizeValue.trim()) || Number(editor.lifesizeValue) < 1 || Number(editor.lifesizeValue) > 65535) {
        setFormError(isEnglish ? 'Lifesize must be an integer between 1 and 65535.' : '生命周期大小必须是 1–65535 的整数。')
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name }, kind)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `${isIke ? 'IKE' : 'IPSec'} crypto profile “${name}” created (not yet committed).` : `已创建 ${isIke ? 'IKE' : 'IPSec'} 加密配置文件“${name}”（尚未提交）。`
          : isEnglish ? `${isIke ? 'IKE' : 'IPSec'} crypto profile “${name}” saved (not yet committed).` : `已保存 ${isIke ? 'IKE' : 'IPSec'} 加密配置文件“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setDirty(false)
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
      title: isEnglish ? `Delete ${isIke ? 'IKE' : 'IPSec'} Crypto Profile` : `删除 ${isIke ? 'IKE' : 'IPSec'} 加密配置文件`,
      message: isEnglish ? `Delete crypto profile “${name}”?` : `确定删除加密配置文件“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'IKE gateways or IPSec tunnels referencing this profile may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此配置文件的 IKE 网关或 IPSec 隧道可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete Profile' : '删除配置文件',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(isEnglish ? `Crypto profile “${name}” deleted (not yet committed).` : `已删除加密配置文件“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const algorithmLabel = (value: string): string => {
    if (value === 'null') return isEnglish ? 'NULL' : 'NULL（仅认证）'
    if (value === 'non-auth') return isEnglish ? 'Non-Auth' : '不认证'
    if (value === 'none') return isEnglish ? 'None' : '无'
    return value.toUpperCase()
  }

  const dhLabel = (value: string): string => {
    if (value === 'no-pfs') return isEnglish ? 'No PFS' : '不启用 PFS'
    return value.replace(/^group/, 'Group ')
  }

  const summary = (entry: XmlElement): { algos: string; lifetime: string; extras: string } => {
    const data = readEditor(entry, kind)
    const unitLabel = isEnglish ? LIFETIME_UNITS.find((item) => item.value === data.lifetimeUnit)?.labelEn ?? data.lifetimeUnit : LIFETIME_UNITS.find((item) => item.value === data.lifetimeUnit)?.label ?? data.lifetimeUnit
    const lifetime = `${data.lifetimeValue} ${unitLabel.toLowerCase ? (isEnglish ? unitLabel.toLowerCase() : unitLabel) : unitLabel}`
    if (isIke) {
      return {
        algos: `${data.encryption.map(algorithmLabel).join(' / ')} · ${data.hashes.map(algorithmLabel).join(' / ')}`,
        lifetime,
        extras: `DH ${data.dhGroups.map(dhLabel).join(', ')}${data.authMultiple !== '0' ? ` · ×${data.authMultiple}` : ''}`
      }
    }
    return {
      algos: `${data.mode.toUpperCase()} · ${(data.mode === 'esp' ? data.encryption.map(algorithmLabel).join(' / ') + ' / ' : '')}${data.hashes.map(algorithmLabel).join(' / ')}`,
      lifetime: data.lifesizeEnabled ? `${lifetime} · ${data.lifesizeValue} ${data.lifesizeUnit.toUpperCase()}` : lifetime,
      extras: `PFS ${dhLabel(data.dhGroup)}`
    }
  }

  const pageTitle = isIke ? (isEnglish ? 'IKE Crypto' : 'IKE 加密') : (isEnglish ? 'IPSec Crypto' : 'IPSec 加密')
  const pageDescription = isIke
    ? (isEnglish ? 'Define IKE phase-1 proposals with encryption, hash, DH group, SA lifetime and reauthentication settings.' : '配置 IKE 第一阶段提议：加密算法、哈希算法、DH 组、SA 生命周期与重新认证设置。')
    : (isEnglish ? 'Define IPSec phase-2 proposals with ESP/AH algorithms, PFS DH group, SA lifetime and optional lifesize.' : '配置 IPSec 第二阶段提议：ESP/AH 算法、PFS DH 组、SA 生命周期与可选的生命周期大小。')

  return (
    <div className="page crypto-page">
      <PageHeader
        eyebrow={isEnglish ? `Network > Network Profiles > ${pageTitle}` : `网络 > 网络配置文件 > ${pageTitle}`}
        title={pageTitle}
        description={pageDescription}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：加密配置文件编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? `Failed to load ${pageTitle} profiles: ` : `${pageTitle}配置文件读取失败：`}
          {error}
          <button type="button" className="text-link crypto-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel crypto-panel">
        <div className="panel-toolbar crypto-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search profiles or algorithms...' : '搜索配置文件或算法...'}
          />
          <div className="toolbar-meta crypto-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} profile(s)` : `共 ${filteredEntries.length} 个配置文件`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? `Add ${pageTitle} Profile` : `新建 ${pageTitle} 配置文件`}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<KeyRound size={26} />}
            title={query ? (isEnglish ? 'No matching profiles' : '没有匹配的配置文件') : (isEnglish ? `No ${pageTitle} profiles yet` : `还没有 ${pageTitle} 配置文件`)}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile with selectable algorithms, DH groups and lifetime units; no raw XML required.'
                  : '新建配置文件时直接勾选算法、选择 DH 组与生命周期单位，无需填写底层字段。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? `Add ${pageTitle} Profile` : `新建 ${pageTitle} 配置文件`}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table crypto-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                  <th>{isEnglish ? 'Algorithms' : '算法'}</th>
                  <th>{isEnglish ? 'Lifetime' : '生命周期'}</th>
                  <th>{isEnglish ? 'Options' : '选项'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const data = summary(entry)
                  const raw = readEditor(entry, kind)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="crypto-name">
                          <span className="crypto-icon"><KeyRound size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td>
                        <div className="crypto-algos">
                          <Badge tone={raw.encryption.some((item) => item.includes('gcm')) || raw.mode === 'ah' ? 'violet' : 'blue'}>{isIke ? 'IKE' : raw.mode.toUpperCase()}</Badge>
                          <span>{data.algos}</span>
                        </div>
                      </td>
                      <td><span className="crypto-lifetime">{data.lifetime}</span></td>
                      <td><span className="crypto-extras">{data.extras}</span></td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyEntry(entry)} disabled={offline || loading}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeEntry(entry)} disabled={offline || loading}>
                            <Trash2 size={15} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish ? `Add ${pageTitle} Profile` : `新建 ${pageTitle} 配置文件`
              : isEnglish ? `Edit “${editor.name}”` : `编辑${pageTitle}配置文件“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={820}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="crypto-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Crypto Profile' : '保存加密配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="crypto-editor">
            <section className="crypto-section">
              <div className="crypto-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <Field
                label={isEnglish ? 'Profile Name' : '配置文件名称'}
                required
                hint={isEnglish ? 'Start with a letter; up to 31 letters, numbers, ".", "_" and "-" are allowed, for example IKE-CORP-2026.' : '需以字母开头，最多 31 个字符，仅支持字母、数字、点、下划线和短横线，例如 IKE-CORP-2026。'}
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={31}
                  placeholder={isEnglish ? 'for example IKE-CORP-2026' : '例如 IKE-CORP-2026'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
              {!isIke ? (
                <div className="crypto-mode-grid" role="radiogroup" aria-label={isEnglish ? 'IPSec mode' : 'IPSec 模式'}>
                  {IPSEC_MODES.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={editor.mode === option.id}
                      className={`crypto-mode-card ${editor.mode === option.id ? 'is-selected' : ''}`}
                      onClick={() => updateEditor({ mode: option.id })}
                    >
                      <span className="crypto-radio" aria-hidden="true" />
                      <span>
                        <strong>{isEnglish ? option.labelEn : option.label}</strong>
                        <small>{isEnglish ? option.hintEn : option.hint}</small>
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </section>

            <section className="crypto-section">
              <div className="crypto-section-head">
                <div>
                  <h3>{isEnglish ? 'Proposal Algorithms' : '提议算法'}</h3>
                  <p>{isEnglish ? 'Select one or more options for each algorithm family; multiple selections create fallback proposals.' : '每组至少选择一项；多选会生成多个候选提议，供对端协商选择。'}</p>
                </div>
              </div>
              {(isIke || editor.mode === 'esp') ? (
                <div className="crypto-option-block">
                  <span className="crypto-option-title">{isEnglish ? 'Encryption' : '加密算法'}</span>
                  <div className="crypto-check-grid">
                    {(isIke ? ENCRYPTION_OPTIONS : IPSEC_ENCRYPTION_OPTIONS).map((option) => (
                      <Checkbox
                        key={option.value}
                        checked={editor.encryption.includes(option.value)}
                        label={isEnglish ? option.label.replace('仅认证', 'Authentication only') : option.label}
                        onChange={(event) => toggleValue('encryption', option.value, event.target.checked)}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
              <div className="crypto-option-block">
                <span className="crypto-option-title">{isIke ? (isEnglish ? 'Hash' : '哈希算法') : (isEnglish ? 'Authentication' : '认证算法')}</span>
                <div className="crypto-check-grid">
                  {(isIke ? IKE_HASH_OPTIONS : IPSEC_AUTH_OPTIONS).map((option) => (
                    <Checkbox
                      key={option.value}
                      checked={editor.hashes.includes(option.value)}
                      label={isEnglish ? option.labelEn : option.label}
                      onChange={(event) => toggleValue('hashes', option.value, event.target.checked)}
                    />
                  ))}
                </div>
              </div>
              <div className="crypto-option-block">
                <span className="crypto-option-title">{isIke ? 'DH Group' : 'PFS DH Group'}</span>
                {isIke ? (
                  <div className="crypto-check-grid">
                    {DH_OPTIONS.map((option) => (
                      <Checkbox
                        key={option.value}
                        checked={editor.dhGroups.includes(option.value)}
                        label={isEnglish ? option.label.replace('（', ' (').replace('）', ')') : option.label}
                        onChange={(event) => toggleValue('dhGroups', option.value, event.target.checked)}
                      />
                    ))}
                  </div>
                ) : (
                  <SelectInput value={editor.dhGroup} aria-label={isEnglish ? 'PFS DH group' : 'PFS DH 组'} onChange={(event) => updateEditor({ dhGroup: event.target.value })}>
                    {IPSEC_DH_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}
                  </SelectInput>
                )}
              </div>
            </section>

            <section className="crypto-section">
              <div className="crypto-section-head">
                <div>
                  <h3>{isEnglish ? 'Lifetime & Optional Settings' : '生命周期与可选设置'}</h3>
                  <p>{isEnglish ? 'Set the SA lifetime and, for IPSec, optionally cap the SA volume.' : '设置 SA 生命周期；IPSec 还可选择按流量大小限制 SA。'}</p>
                </div>
              </div>
              <div className="crypto-lifetime-grid">
                <Field
                  label={isEnglish ? 'SA Lifetime' : 'SA 生命周期'}
                  required
                  hint={isEnglish ? 'Ranges: seconds 180–65535, minutes 3–65535, hours 1–65535, days 1–365.' : '范围：秒 180–65535、分钟 3–65535、小时 1–65535、天 1–365。'}
                >
                  <div className="crypto-value-unit">
                    <TextInput value={editor.lifetimeValue} inputMode="numeric" maxLength={5} aria-label={isEnglish ? 'Lifetime value' : '生命周期数值'} onChange={(event) => updateEditor({ lifetimeValue: event.target.value.replace(/[^\d]/g, '') })} />
                    <SelectInput value={editor.lifetimeUnit} aria-label={isEnglish ? 'Lifetime unit' : '生命周期单位'} onChange={(event) => updateEditor({ lifetimeUnit: event.target.value as LifetimeUnit })}>
                      {LIFETIME_UNITS.map((unit) => <option key={unit.value} value={unit.value}>{isEnglish ? unit.labelEn : unit.label}</option>)}
                    </SelectInput>
                  </div>
                </Field>
                {isIke ? (
                  <Field label={isEnglish ? 'Reauthentication Multiple' : '重新认证倍数'} hint={isEnglish ? '0 disables reauthentication; 1–50 multiplies the rekey lifetime.' : '0 表示禁用重新认证；1–50 为 rekey 生命周期的倍数。'}>
                    <TextInput value={editor.authMultiple} inputMode="numeric" maxLength={2} aria-label={isEnglish ? 'Reauthentication multiple' : '重新认证倍数'} onChange={(event) => updateEditor({ authMultiple: event.target.value.replace(/[^\d]/g, '') })} />
                  </Field>
                ) : (
                  <div className="crypto-lifesize">
                    <Checkbox checked={editor.lifesizeEnabled} label={isEnglish ? 'Limit SA Lifesize' : '限制 SA 生命周期大小'} onChange={(event) => updateEditor({ lifesizeEnabled: event.target.checked })} />
                    <div className="crypto-value-unit">
                      <TextInput value={editor.lifesizeValue} inputMode="numeric" maxLength={5} disabled={!editor.lifesizeEnabled} aria-label={isEnglish ? 'Lifesize value' : '生命周期大小数值'} onChange={(event) => updateEditor({ lifesizeValue: event.target.value.replace(/[^\d]/g, '') })} />
                      <SelectInput value={editor.lifesizeUnit} disabled={!editor.lifesizeEnabled} aria-label={isEnglish ? 'Lifesize unit' : '生命周期大小单位'} onChange={(event) => updateEditor({ lifesizeUnit: event.target.value as LifeSizeUnit })}>
                        {LIFESIZE_UNITS.map((unit) => <option key={unit.value} value={unit.value}>{isEnglish ? unit.labelEn : unit.label}</option>)}
                      </SelectInput>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="crypto-editor-note">
              {isEnglish ? 'Algorithm names and validation ranges come from the local PAN-OS schema; edits only change the candidate configuration.' : '算法名称与取值范围来自本地 PAN-OS schema；保存仅修改候选配置，不会自动提交。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}

export function IkeCryptoProfilesPage(): JSX.Element {
  return <CryptoProfilesPage kind="ike" />
}

export function IpsecCryptoProfilesPage(): JSX.Element {
  return <CryptoProfilesPage kind="ipsec" />
}
