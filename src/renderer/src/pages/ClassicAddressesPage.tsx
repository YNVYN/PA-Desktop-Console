import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleMinus,
  CirclePlus,
  Copy,
  FileDown,
  Paperclip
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
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
type AddressType = 'ip-netmask' | 'ip-range' | 'fqdn' | 'ip-wildcard'
const TYPE_OPTIONS: Array<{ key: AddressType; en: string; zh: string }> = [
  { key: 'ip-netmask', en: 'IP Netmask', zh: 'IP 掩码' },
  { key: 'ip-range', en: 'IP Range', zh: 'IP 范围' },
  { key: 'fqdn', en: 'FQDN', zh: 'FQDN' },
  { key: 'ip-wildcard', en: 'IP Wildcard', zh: 'IP 通配符' }
]
type AddressRow = { entry: XmlElement; name: string; type: AddressType; value: string; description: string; tags: string[] }
type AddressEditor = {
  isNew: boolean
  originalName: string
  name: string
  type: AddressType
  value: string
  description: string
  tags: string[]
  entry: XmlElement | null
}
const TYPE_KEYS: AddressType[] = ['ip-netmask', 'ip-range', 'fqdn', 'ip-wildcard']

function typeLabel(type: AddressType, isEnglish: boolean): string {
  const item = TYPE_OPTIONS.find((option) => option.key === type)
  return item ? (isEnglish ? item.en : item.zh) : type
}
function readAddress(entry: XmlElement): { type: AddressType; value: string; tags: string[]; description: string } {
  let type: AddressType = 'ip-netmask'
  for (const key of TYPE_KEYS) {
    const node = entry.children.find((child) => child.tag === key)
    if (node) { type = key; break }
  }
  const value = entry.children.find((child) => child.tag === type)?.text?.trim() ?? ''
  const tagsNode = entry.children.find((child) => child.tag === 'tag')
  const tags = (tagsNode?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
  return { type, value, tags, description: entry.children.find((child) => child.tag === 'description')?.text?.trim() ?? '' }
}
function validIpv4(value: string): boolean {
  const parts = value.split('.')
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}
function validIpv6(value: string): boolean {
  return /^[0-9a-fA-F:]+$/.test(value) && value.includes(':')
}
function validAddressValue(type: AddressType, value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  if (type === 'fqdn') return /^(?=.{1,255}$)[A-Za-z0-9_]([A-Za-z0-9._-])+[A-Za-z0-9]$/.test(trimmed)
  if (type === 'ip-range') {
    const [left, right, extra] = trimmed.split(/[-]/)
    return extra === undefined && left !== undefined && right !== undefined && (validIpv4(left.trim()) || validIpv6(left.trim())) && (validIpv4(right.trim()) || validIpv6(right.trim()))
  }
  if (type === 'ip-wildcard') return /^(?:\d{1,3}\.){3}\d{1,3}\/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(trimmed)
  const [address, prefix, extra] = trimmed.split('/')
  if (extra !== undefined) return false
  if (address.includes(':')) {
    if (!validIpv6(address)) return false
    if (prefix === undefined) return true
    return /^\d+$/.test(prefix) && Number(prefix) >= 0 && Number(prefix) <= 128
  }
  if (!validIpv4(address)) return false
  if (prefix === undefined) return true
  return /^\d+$/.test(prefix) && Number(prefix) >= 0 && Number(prefix) <= 32
}
function applyAddress(editor: AddressEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['description', ...TYPE_KEYS, 'tag'].includes(child.tag))
  if (editor.description.trim()) {
    const node = emptyElement('description')
    node.text = editor.description.trim()
    entry.children.push(node)
  }
  const addressNode = emptyElement(editor.type)
  addressNode.text = editor.value.trim()
  entry.children.push(addressNode)
  if (editor.tags.length > 0) {
    const tagsNode = emptyElement('tag')
    for (const tag of editor.tags) {
      const member = emptyElement('member')
      member.text = tag
      tagsNode.children.push(member)
    }
    entry.children.push(tagsNode)
  }
  return entry
}

export function ClassicAddressesPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'address' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/address`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [tags, setTags] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<AddressEditor | null>(null)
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
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']`
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const [result, tagResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/tag` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const tagSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'tag' }]
        const tagNode = parseConfigResponse(tagResult.raw, tagSteps)
        setTags((tagNode?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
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
  }, [baseXPath, reloadKey, steps, vsysName])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = entries.map((entry) => {
      const name = entry.attributes.name ?? ''
      const data = readAddress(entry)
      return { entry, name, ...data } as AddressRow
    }).sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, typeLabel(row.type, isEnglish), row.value, row.description, row.tags.join(' ')].join(' ').toLowerCase().includes(needle))
  }, [entries, isEnglish, query])
  const selectedEntries = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedEntries.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', type: 'ip-netmask', value: '', description: '', tags: [], entry: null })
    setFormError('')
    setDirty(false)
  }
  const openEdit = (row: AddressRow): void => {
    setEditor({ isNew: false, originalName: row.name, name: row.name, type: row.type, value: row.value, description: row.description, tags: [...row.tags], entry: cloneElement(row.entry) })
    setFormError('')
    setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedEntries.length !== 1) return
    const row = selectedEntries[0]
    const name = uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 63)
    setEditor({ isNew: true, originalName: '', name, type: row.type, value: row.value, description: row.description, tags: [...row.tags], entry: null })
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<AddressEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const toggleTag = (name: string, checked: boolean): void => {
    if (!editor) return
    updateEditor({ tags: checked ? [...new Set([...editor.tags, name])].sort() : editor.tags.filter((tag) => tag !== name) })
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this address will be lost on close.' : '当前地址对象的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim() || !editor.value.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter an address name.' : '请输入地址名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]{1,63}$/.test(name)) {
      setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'An address object with this name already exists.' : '已存在同名地址对象。')
      return
    }
    if (!validAddressValue(editor.type, editor.value)) {
      setFormError(isEnglish ? 'Enter a valid address for the selected type.' : '请输入与当前类型匹配的有效地址。')
      return
    }
    if (editor.description.length > 1023) {
      setFormError(isEnglish ? 'Description can be up to 1023 characters.' : '描述最多 1023 个字符。')
      return
    }
    if (editor.tags.length > 64) {
      setFormError(isEnglish ? 'Select at most 64 tags.' : '最多选择 64 个标记。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyAddress(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `Address “${name}” created (not yet committed).` : `已创建地址“${name}”（尚未提交）。`
        : isEnglish ? `Address “${name}” saved (not yet committed).` : `已保存地址“${name}”（尚未提交）。`, 'success')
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
    if (offline || !hasSelection) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Address' : '删除地址',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete address “${selectedEntries[0].name}”?` : `确定删除地址“${selectedEntries[0].name}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected addresses?` : `确定删除选中的 ${selectedEntries.length} 个地址吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} address(es) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个地址（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Type', 'Address', 'Tags']
    const lines = rows.map((row) => [row.name, vsysName, typeLabel(row.type, isEnglish), row.value, row.tags.join('; ')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'addresses.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 227, render: (row: AddressRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 227, render: () => vsysName },
    { key: 'type', label: isEnglish ? 'TYPE' : '类型', width: 227, render: (row: AddressRow) => typeLabel(row.type, isEnglish) },
    { key: 'address', label: isEnglish ? 'ADDRESS' : '地址', width: 317, render: (row: AddressRow) => row.value },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标记', width: 227, render: (row: AddressRow) => row.tags.join(', ') || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedEntries.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-addresses-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：地址编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load addresses: ' : '地址读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'Address' : '地址'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={800}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-address-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Description' : '描述'}>
              <input id="cw-address-description" className="cwui-input" value={editor.description} maxLength={1023} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Type' : '类型'}>
              <div className="cwui-address-type-row">
                <select id="cw-address-type" className="cwui-select" value={editor.type} onChange={(event) => updateEditor({ type: event.target.value as AddressType })}>
                  {TYPE_OPTIONS.map((option) => <option key={option.key} value={option.key}>{isEnglish ? option.en : option.zh}</option>)}
                </select>
                <input id="cw-address-value" className={`cwui-input ${!editor.value.trim() ? 'is-invalid' : ''}`} value={editor.value} spellCheck={false} placeholder={editor.type === 'fqdn' ? 'example.com' : editor.type === 'ip-netmask' ? '192.168.80.0/24' : editor.type === 'ip-range' ? '192.168.80.1-192.168.80.10' : '10.0.0.0/255.255.255.0'} onChange={(event) => updateEditor({ value: event.target.value })} />
              </div>
            </CwFormRow>
            <div className="cwui-address-help">{isEnglish ? 'Enter an IP address or a network using the slash notation (Ex. 192.168.80.150 or 192.168.80.0/24). You can also enter an IPv6 address or an IPv6 address with its prefix (Ex. 2001:db8:123:1::1 or 2001:db8:123:1::/64).' : '输入 IP 地址或使用斜线记法的网络（例如 192.168.80.150 或 192.168.80.0/24），也可输入 IPv6 地址或带前缀的 IPv6 地址（例如 2001:db8:123:1::1 或 2001:db8:123:1::/64）。'}</div>
            <CwFormRow label={isEnglish ? 'Tags' : '标记'}>
              {tags.length === 0 ? <div className="cwui-form-note">{isEnglish ? 'No tags available.' : '没有可用标记。'}</div> : (
                <div className="cwui-tag-box">
                  {tags.map((tag) => (
                    <label key={tag} className="cwui-check"><input type="checkbox" checked={editor.tags.includes(tag)} onChange={(event) => toggleTag(tag, event.target.checked)} /><span>{tag}</span></label>
                  ))}
                </div>
              )}
            </CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
