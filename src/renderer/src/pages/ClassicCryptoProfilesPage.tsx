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
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwOrderedSelectList,
  CwSearchBar,
  type CwAction,
  type CwColumn,
  type CwOrderedListOption
} from './classic/CwKit'
import './ClassicCryptoProfilesPage.css'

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

const IKE_ENCRYPTION_VALUES = ['aes-256-gcm', 'aes-128-gcm', 'aes-256-cbc', 'aes-192-cbc', 'aes-128-cbc', '3des']
const IPSEC_ENCRYPTION_VALUES = [...IKE_ENCRYPTION_VALUES, 'null']
const IKE_HASH_VALUES = ['sha256', 'sha384', 'sha512', 'sha1', 'md5', 'non-auth']
const IPSEC_HASH_VALUES = ['sha256', 'sha384', 'sha512', 'sha1', 'md5', 'none']
const IPSEC_AH_HASH_VALUES = ['sha256', 'sha384', 'sha512', 'sha1', 'md5']
const DH_GROUP_VALUES = ['group1', 'group2', 'group5', 'group14', 'group15', 'group16', 'group19', 'group20', 'group21']
const IPSEC_DH_VALUES = ['no-pfs', ...DH_GROUP_VALUES]
const LIFETIME_UNITS: LifetimeUnit[] = ['seconds', 'minutes', 'hours', 'days']
const LIFESIZE_UNITS: LifeSizeUnit[] = ['kb', 'mb', 'gb', 'tb']
const LIFETIME_LIMITS: Record<LifetimeUnit, { min: number; max: number }> = {
  seconds: { min: 180, max: 65535 },
  minutes: { min: 3, max: 65535 },
  hours: { min: 1, max: 65535 },
  days: { min: 1, max: 365 }
}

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
  for (const unit of LIFETIME_UNITS) {
    const value = readText(node, unit)
    if (value) return { value, unit }
  }
  return fallback
}

function readLifesize(entry: XmlElement): { enabled: boolean; value: string; unit: LifeSizeUnit } {
  const node = childOf(entry, 'lifesize')
  if (!node) return { enabled: false, value: '1024', unit: 'mb' }
  for (const unit of LIFESIZE_UNITS) {
    const value = readText(node, unit)
    if (value) return { enabled: true, value, unit }
  }
  return { enabled: false, value: '1024', unit: 'mb' }
}

function emptyProfile(kind: CryptoKind): Omit<CryptoEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  return {
    mode: 'esp',
    encryption: [],
    hashes: [],
    dhGroups: [],
    dhGroup: 'group2',
    lifetimeValue: kind === 'ike' ? '8' : '1',
    lifetimeUnit: 'hours',
    authMultiple: '0',
    lifesizeEnabled: false,
    lifesizeValue: '1024',
    lifesizeUnit: 'mb'
  }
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

function unitLabel(unit: LifetimeUnit, isEnglish: boolean): string {
  if (isEnglish) return unit.charAt(0).toUpperCase() + unit.slice(1)
  return { seconds: '秒', minutes: '分钟', hours: '小时', days: '天' }[unit]
}

function lifetimeText(value: string, unit: LifetimeUnit, isEnglish: boolean): string {
  if (isEnglish) return `${value} ${unit}`
  return `${value} ${unitLabel(unit, false)}`
}

function lifesizeText(value: string, unit: LifeSizeUnit): string {
  return `${value} ${unit.toUpperCase()}`
}

function listOptionLabel(value: string, isEnglish: boolean): string {
  if (value === 'non-auth') return isEnglish ? 'non-auth' : '不认证'
  if (value === 'none') return isEnglish ? 'none' : '无'
  return value
}

function listOptions(values: string[], isEnglish: boolean): CwOrderedListOption[] {
  return values.map((value) => ({ value, label: listOptionLabel(value, isEnglish) }))
}

function xpathName(value: string): string {
  return value.replace(/'/g, '&apos;')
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
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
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

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return entries
    return entries.filter((entry) => {
      const data = readEditor(entry, kind)
      return [
        entry.attributes.name ?? '',
        data.mode,
        ...data.encryption,
        ...data.hashes,
        ...data.dhGroups,
        data.dhGroup,
        data.lifetimeUnit,
        data.lifetimeValue
      ].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, kind, query])

  const selectedRows = rows.filter((entry) => selectedKeys.includes(entry.attributes.name ?? ''))
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...emptyProfile(kind), entry: null })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, ...readEditor(entry, kind), entry: cloneElement(entry) })
    setDirty(false)
    setFormError('')
  }

  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const source = selectedRows[0]
    const name = uniqueCopyName(source.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 31)
    setEditor({ isNew: true, originalName: '', name, ...readEditor(source, kind), entry: null })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<CryptoEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const changeMode = (mode: IpsecMode): void => {
    if (!editor) return
    updateEditor({ mode, hashes: mode === 'ah' ? editor.hashes.filter((value) => value !== 'none') : editor.hashes })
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
    if (isIke) {
      if (editor.encryption.length === 0) {
        setFormError(isEnglish ? 'Add at least one encryption algorithm.' : '请至少添加一种加密算法。')
        return
      }
      if (editor.hashes.length === 0) {
        setFormError(isEnglish ? 'Add at least one hash algorithm.' : '请至少添加一种哈希算法。')
        return
      }
      if (editor.dhGroups.length === 0) {
        setFormError(isEnglish ? 'Add at least one DH group.' : '请至少添加一个 DH 组。')
        return
      }
      if (editor.hashes.includes('non-auth') && !editor.encryption.every((value) => value.endsWith('-gcm'))) {
        setFormError(isEnglish ? 'Non-Auth authentication can only be used with AES-GCM encryption.' : '“不认证”只能与 AES-GCM 加密算法组合使用。')
        return
      }
      if (!/^\d+$/.test(editor.authMultiple.trim()) || Number(editor.authMultiple) < 0 || Number(editor.authMultiple) > 50) {
        setFormError(isEnglish ? 'IKEv2 Authentication Multiple must be an integer between 0 and 50.' : 'IKEv2 认证倍数必须是 0–50 的整数。')
        return
      }
    } else {
      if (editor.mode === 'esp' && editor.encryption.length === 0) {
        setFormError(isEnglish ? 'Add at least one encryption algorithm.' : '请至少添加一种加密算法。')
        return
      }
      if (editor.hashes.length === 0) {
        setFormError(isEnglish ? 'Add at least one authentication algorithm.' : '请至少添加一种认证算法。')
        return
      }
      if (editor.mode === 'ah' && editor.hashes.includes('none')) {
        setFormError(isEnglish ? 'AH mode does not support None authentication.' : 'AH 模式不支持“无”认证。')
        return
      }
      if (!IPSEC_DH_VALUES.includes(editor.dhGroup)) {
        setFormError(isEnglish ? 'Select a valid DH group.' : '请选择有效的 DH 组。')
        return
      }
    }
    const limits = LIFETIME_LIMITS[editor.lifetimeUnit]
    if (!/^\d+$/.test(editor.lifetimeValue.trim()) || Number(editor.lifetimeValue) < limits.min || Number(editor.lifetimeValue) > limits.max) {
      setFormError(isEnglish ? `Lifetime must be between ${limits.min} and ${limits.max} ${unitLabel(editor.lifetimeUnit, true).toLowerCase()}.` : `生命周期需为 ${limits.min}–${limits.max} ${unitLabel(editor.lifetimeUnit, false)}。`)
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
                xpath: `${baseXPath}/entry[@name='${xpathName(editor.originalName)}']`,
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
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const names = selectedRows.map((entry) => entry.attributes.name ?? '')
    const ok = await confirm({
      title: isEnglish ? `Delete ${isIke ? 'IKE' : 'IPSec'} Crypto Profile` : `删除 ${isIke ? 'IKE' : 'IPSec'} 加密配置文件`,
      message: names.length === 1
        ? isEnglish ? `Delete crypto profile “${names[0]}”?` : `确定删除加密配置文件“${names[0]}”吗？`
        : isEnglish ? `Delete ${names.length} selected crypto profiles?` : `确定删除选中的 ${names.length} 个加密配置文件吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'IKE gateways or IPSec tunnels referencing this profile may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此配置文件的 IKE 网关或 IPSec 隧道可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete Profile' : '删除配置文件',
      danger: true
    })
    if (!ok) return
    try {
      for (const name of names) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${xpathName(name)}']` }))
      }
      notify(
        names.length === 1
          ? isEnglish ? `Crypto profile “${names[0]}” deleted (not yet committed).` : `已删除加密配置文件“${names[0]}”（尚未提交）。`
          : isEnglish ? `${names.length} crypto profiles deleted (not yet committed).` : `已删除 ${names.length} 个加密配置文件（尚未提交）。`,
        'success'
      )
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = isIke
      ? ['Name', 'Encryption', 'Authentication', 'DH Group', 'Key Lifetime']
      : ['Name', 'ESP/AH', 'Encryption', 'Authentication', 'DH Group', 'Lifetime', 'Lifesize']
    const escape = (value: string): string => `"${value.replace(/"/g, '""')}"`
    const lines = rows.map((entry) => {
      const data = readEditor(entry, kind)
      if (isIke) {
        return [entry.attributes.name ?? '', data.encryption.join(', '), data.hashes.join(', '), data.dhGroups.join(', '), lifetimeText(data.lifetimeValue, data.lifetimeUnit, true)].map(escape).join(',')
      }
      return [
        entry.attributes.name ?? '',
        data.mode.toUpperCase(),
        data.encryption.join(', '),
        data.hashes.join(', '),
        data.dhGroup,
        lifetimeText(data.lifetimeValue, data.lifetimeUnit, true),
        data.lifesizeEnabled ? lifesizeText(data.lifesizeValue, data.lifesizeUnit) : ''
      ].map(escape).join(',')
    })
    const blob = new Blob([[header.map(escape).join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = isIke ? 'ike-crypto-profiles.csv' : 'ipsec-crypto-profiles.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns: Array<CwColumn<XmlElement>> = isIke
    ? [
        {
          key: 'name',
          label: isEnglish ? 'NAME' : '名称',
          width: 190,
          render: (entry) => {
            const name = entry.attributes.name ?? ''
            return <button type="button" className="cwui-link" title={name} onClick={(event) => { event.stopPropagation(); openEdit(entry) }}>{name}</button>
          }
        },
        { key: 'encryption', label: isEnglish ? 'ENCRYPTION' : '加密', width: 220, render: (entry) => readEditor(entry, kind).encryption.join(', ') },
        { key: 'authentication', label: isEnglish ? 'AUTHENTICATION' : '认证', width: 180, render: (entry) => readEditor(entry, kind).hashes.join(', ') },
        { key: 'dhgroup', label: isEnglish ? 'DH GROUP' : 'DH 组', width: 130, render: (entry) => readEditor(entry, kind).dhGroups.join(', ') },
        { key: 'lifetime', label: isEnglish ? 'KEY LIFETIME' : '密钥生命周期', width: 130, render: (entry) => { const data = readEditor(entry, kind); return lifetimeText(data.lifetimeValue, data.lifetimeUnit, isEnglish) } }
      ]
    : [
        {
          key: 'name',
          label: isEnglish ? 'NAME' : '名称',
          width: 170,
          render: (entry) => {
            const name = entry.attributes.name ?? ''
            return <button type="button" className="cwui-link" title={name} onClick={(event) => { event.stopPropagation(); openEdit(entry) }}>{name}</button>
          }
        },
        { key: 'mode', label: 'ESP/AH', width: 80, render: (entry) => readEditor(entry, kind).mode.toUpperCase() },
        { key: 'encryption', label: isEnglish ? 'ENCRYPTION' : '加密', width: 210, render: (entry) => readEditor(entry, kind).encryption.join(', ') },
        { key: 'authentication', label: isEnglish ? 'AUTHENTICATION' : '认证', width: 170, render: (entry) => readEditor(entry, kind).hashes.join(', ') },
        { key: 'dhgroup', label: isEnglish ? 'DH GROUP' : 'DH 组', width: 115, render: (entry) => readEditor(entry, kind).dhGroup },
        { key: 'lifetime', label: isEnglish ? 'LIFETIME' : '生命周期', width: 120, render: (entry) => { const data = readEditor(entry, kind); return lifetimeText(data.lifetimeValue, data.lifetimeUnit, isEnglish) } },
        { key: 'lifesize', label: isEnglish ? 'LIFESIZE' : '生命周期大小', width: 110, render: (entry) => { const data = readEditor(entry, kind); return data.lifesizeEnabled ? lifesizeText(data.lifesizeValue, data.lifesizeUnit) : '' } }
      ]

  const actions: CwAction[] = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  const editorData = editor
  const encryptionOptions = isIke
    ? listOptions(IKE_ENCRYPTION_VALUES, isEnglish)
    : editorData?.mode === 'ah'
      ? []
      : listOptions(IPSEC_ENCRYPTION_VALUES, isEnglish)
  const hashOptions = isIke
    ? listOptions(IKE_HASH_VALUES, isEnglish)
    : listOptions(editorData?.mode === 'ah' ? IPSEC_AH_HASH_VALUES : IPSEC_HASH_VALUES, isEnglish)
  const dhGroupOptions = DH_GROUP_VALUES.map((value) => ({ value }))
  const ipsecDhOptions = IPSEC_DH_VALUES.map((value) => ({ value }))
  const lifetimeUnitOptions = LIFETIME_UNITS.map((unit) => ({ value: unit, label: unitLabel(unit, isEnglish) }))
  const lifesizeUnitOptions = LIFESIZE_UNITS.map((unit) => ({ value: unit, label: unit.toUpperCase() }))
  const listsFilled = editorData !== null && (isIke
    ? editorData.encryption.length > 0 && editorData.hashes.length > 0 && editorData.dhGroups.length > 0
    : (editorData.mode === 'ah' || editorData.encryption.length > 0) && editorData.hashes.length > 0)
  const okDisabled = !editorData || saving || !editorData.name.trim() || !listsFilled

  return (
    <div className="cwui-page cwui-crypto-page">
      {offline ? <div className="cwui-banner">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：加密配置文件编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? `Failed to load ${isIke ? 'IKE' : 'IPSec'} crypto profiles: ` : `${isIke ? 'IKE' : 'IPSec'} 加密配置文件读取失败：`}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={(value) => { setQuery(value); setSelectedKeys([]) }} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid
        groups={[{ columns }]}
        rows={rows}
        rowKey={(entry) => entry.attributes.name ?? ''}
        selectedKeys={selectedKeys}
        onSelectKeys={setSelectedKeys}
        loading={loading}
        isEnglish={isEnglish}
        showCheckboxes={false}
      />
      <CwActionBar actions={actions} />
      {editorData ? (
        <CwDialog
          title={isEnglish ? (isIke ? 'IKE Crypto Profile' : 'IPSec Crypto Profile') : (isIke ? 'IKE 加密配置文件' : 'IPSec 加密配置文件')}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={800}
          className="cwui-crypto-dialog"
        >
          <div className="cwui-form cwui-crypto-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input
                id="cw-crypto-name"
                className={`cwui-input ${!editorData.name.trim() ? 'is-invalid' : ''}`}
                value={editorData.name}
                disabled={!editorData.isNew}
                maxLength={31}
                spellCheck={false}
                autoComplete="off"
                autoFocus
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </CwFormRow>
            {isIke ? (
              <div className="cwui-crypto-ike-layout">
                <div className="cwui-crypto-col">
                  <CwOrderedSelectList
                    title={isEnglish ? 'DH GROUP' : 'DH 组'}
                    values={editorData.dhGroups}
                    options={dhGroupOptions}
                    onChange={(values) => updateEditor({ dhGroups: values })}
                    isEnglish={isEnglish}
                    height={132}
                    defaultValue="group2"
                    disabled={offline}
                    inputName="dh-groups"
                  />
                  <CwOrderedSelectList
                    title={isEnglish ? 'AUTHENTICATION' : '认证'}
                    values={editorData.hashes}
                    options={hashOptions}
                    onChange={(values) => updateEditor({ hashes: values })}
                    isEnglish={isEnglish}
                    height={100}
                    defaultValue="sha1"
                    disabled={offline}
                    inputName="hashes"
                  />
                </div>
                <div className="cwui-crypto-col">
                  <CwOrderedSelectList
                    title={isEnglish ? 'ENCRYPTION' : '加密'}
                    values={editorData.encryption}
                    options={encryptionOptions}
                    onChange={(values) => updateEditor({ encryption: values })}
                    isEnglish={isEnglish}
                    height={160}
                    defaultValue="aes-128-cbc"
                    disabled={offline}
                    inputName="encryption"
                  />
                  <fieldset className="cwui-fieldset cwui-crypto-timers">
                    <legend>{isEnglish ? 'Timers' : '计时器'}</legend>
                    <CwFormRow label={isEnglish ? 'Key Lifetime' : '密钥生命周期'}>
                      <div className="cwui-crypto-stack">
                        <select
                          id="cw-crypto-lifetime-unit"
                          className="cwui-select"
                          value={editorData.lifetimeUnit}
                          onChange={(event) => updateEditor({ lifetimeUnit: event.target.value as LifetimeUnit })}
                        >
                          {lifetimeUnitOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>
                        <input
                          id="cw-crypto-lifetime-value"
                          className="cwui-input"
                          value={editorData.lifetimeValue}
                          maxLength={5}
                          spellCheck={false}
                          onChange={(event) => updateEditor({ lifetimeValue: event.target.value })}
                        />
                        <div className="cwui-help">{isEnglish ? 'Minimum lifetime = 3 mins' : '最小生命周期 = 3 分钟'}</div>
                      </div>
                    </CwFormRow>
                    <CwFormRow label={isEnglish ? 'IKEv2 Authentication Multiple' : 'IKEv2 认证倍数'}>
                      <input
                        id="cw-crypto-auth-multiple"
                        className="cwui-input"
                        value={editorData.authMultiple}
                        maxLength={2}
                        spellCheck={false}
                        onChange={(event) => updateEditor({ authMultiple: event.target.value })}
                      />
                    </CwFormRow>
                  </fieldset>
                </div>
              </div>
            ) : (
              <div className="cwui-crypto-ipsec-layout">
                <div className="cwui-crypto-col">
                  <CwFormRow label={isEnglish ? 'IPSec Protocol' : 'IPSec 协议'}>
                    <select
                      id="cw-crypto-mode"
                      className="cwui-select"
                      value={editorData.mode}
                      onChange={(event) => changeMode(event.target.value as IpsecMode)}
                    >
                      <option value="esp">ESP</option>
                      <option value="ah">AH</option>
                    </select>
                  </CwFormRow>
                  {editorData.mode === 'esp' ? (
                    <CwOrderedSelectList
                      title={isEnglish ? 'ENCRYPTION' : '加密'}
                      values={editorData.encryption}
                      options={encryptionOptions}
                      onChange={(values) => updateEditor({ encryption: values })}
                      isEnglish={isEnglish}
                      height={160}
                      defaultValue="aes-128-cbc"
                      disabled={offline}
                      inputName="encryption"
                    />
                  ) : null}
                  <CwOrderedSelectList
                    title={isEnglish ? 'AUTHENTICATION' : '认证'}
                    values={editorData.hashes}
                    options={hashOptions}
                    onChange={(values) => updateEditor({ hashes: values })}
                    isEnglish={isEnglish}
                    height={editorData.mode === 'ah' ? 240 : 110}
                    defaultValue="sha1"
                    disabled={offline}
                    inputName="hashes"
                  />
                </div>
                <div className="cwui-crypto-col">
                  <CwFormRow label={isEnglish ? 'DH Group' : 'DH 组'}>
                    <select
                      id="cw-crypto-dh-group"
                      className="cwui-select"
                      value={editorData.dhGroup}
                      onChange={(event) => updateEditor({ dhGroup: event.target.value })}
                    >
                      {ipsecDhOptions.map((option) => <option key={option.value} value={option.value}>{option.value}</option>)}
                    </select>
                  </CwFormRow>
                  <CwFormRow label={isEnglish ? 'Lifetime' : '生命周期'}>
                    <div className="cwui-crypto-stack">
                      <select
                        id="cw-crypto-lifetime-unit"
                        className="cwui-select"
                        value={editorData.lifetimeUnit}
                        onChange={(event) => updateEditor({ lifetimeUnit: event.target.value as LifetimeUnit })}
                      >
                        {lifetimeUnitOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                      <input
                        id="cw-crypto-lifetime-value"
                        className="cwui-input"
                        value={editorData.lifetimeValue}
                        maxLength={5}
                        spellCheck={false}
                        onChange={(event) => updateEditor({ lifetimeValue: event.target.value })}
                      />
                      <div className="cwui-help">{isEnglish ? 'Minimum lifetime = 3 mins' : '最小生命周期 = 3 分钟'}</div>
                    </div>
                  </CwFormRow>
                  <fieldset className="cwui-fieldset cwui-crypto-lifesize">
                    <legend>
                      <label className="cwui-crypto-enable">
                        <input
                          id="cw-crypto-lifesize-enabled"
                          type="checkbox"
                          checked={editorData.lifesizeEnabled}
                          onChange={(event) => updateEditor({ lifesizeEnabled: event.target.checked })}
                        />
                        <span>{isEnglish ? 'Enable' : '启用'}</span>
                      </label>
                    </legend>
                    <CwFormRow label="Lifesize">
                      <div className="cwui-crypto-stack">
                        <select
                          id="cw-crypto-lifesize-unit"
                          className="cwui-select"
                          value={editorData.lifesizeUnit}
                          disabled={!editorData.lifesizeEnabled}
                          onChange={(event) => updateEditor({ lifesizeUnit: event.target.value as LifeSizeUnit })}
                        >
                          {lifesizeUnitOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>
                        <input
                          id="cw-crypto-lifesize-value"
                          className="cwui-input"
                          value={editorData.lifesizeValue}
                          maxLength={5}
                          spellCheck={false}
                          disabled={!editorData.lifesizeEnabled}
                          onChange={(event) => updateEditor({ lifesizeValue: event.target.value })}
                        />
                        <div className="cwui-help">{isEnglish ? 'Recommended lifesize is 100MB or greater' : '建议生命周期大小不低于 100MB'}</div>
                      </div>
                    </CwFormRow>
                  </fieldset>
                </div>
              </div>
            )}
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}

export function ClassicIkeCryptoProfilesPage(): JSX.Element {
  return <CryptoProfilesPage kind="ike" />
}

export function ClassicIpsecCryptoProfilesPage(): JSX.Element {
  return <CryptoProfilesPage kind="ipsec" />
}
