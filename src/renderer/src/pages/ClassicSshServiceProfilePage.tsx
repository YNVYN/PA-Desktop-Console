import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, CircleMinus, CirclePlus, FileDown } from 'lucide-react'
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
import { downloadTextFile } from '../lib/format'
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDeviceGeneric.css'

type SshProfileKind = 'mgmt' | 'ha'
const DEVICE_NAME = 'localhost.localdomain'
const DEVICE_STEPS: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'deviceconfig' }, { key: 'system' }, { key: 'ssh' }, { key: 'profiles' }]
const MGMT_STEPS: PathStep[] = [...DEVICE_STEPS, { key: 'mgmt-profiles' }, { key: 'server-profiles' }]
const HA_STEPS: PathStep[] = [...DEVICE_STEPS, { key: 'ha-profiles' }]
const BASE: Record<SshProfileKind, string> = {
  mgmt: `/config/devices/entry[@name='${DEVICE_NAME}']/deviceconfig/system/ssh/profiles/mgmt-profiles/server-profiles`,
  ha: `/config/devices/entry[@name='${DEVICE_NAME}']/deviceconfig/system/ssh/profiles/ha-profiles`
}
const STEPS: Record<SshProfileKind, PathStep[]> = { mgmt: MGMT_STEPS, ha: HA_STEPS }
const CIPHERS = ['aes128-cbc', 'aes192-cbc', 'aes256-cbc', 'aes128-ctr', 'aes192-ctr', 'aes256-ctr', 'aes128-gcm', 'aes256-gcm']
const MACS = ['hmac-sha1', 'hmac-sha2-256', 'hmac-sha2-512']
const KEXS = ['diffie-hellman-group14-sha1', 'ecdh-sha2-nistp256', 'ecdh-sha2-nistp384', 'ecdh-sha2-nistp521']
const HOSTKEYS = ['ECDSA:256', 'ECDSA:384', 'ECDSA:521', 'RSA:2048', 'RSA:3072', 'RSA:4096', 'all']
const DATA_VALUES = ['default', '10', '50', '100', '250', '500', '1000', '2000', '4000']
const INTERVAL_VALUES = ['default', '10', '60', '300', '600', '1800', '3600']
const PACKETS_VALUES = ['default', '12', '16', '20', '24', '27']

interface SshProfileData {
  ciphers: string[]
  macs: string[]
  kexs: string[]
  hostkey: string
  data: string
  interval: string
  packets: string
}
interface SshProfileRow {
  key: string
  name: string
  kind: SshProfileKind
  entry: XmlElement
  data: SshProfileData
}
interface SshEditor extends SshProfileData {
  isNew: boolean
  originalName: string
  name: string
  kind: SshProfileKind
  entry?: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}
function readMembers(entry: XmlElement, tag: string): string[] {
  return (childOf(entry, tag)?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
}
function readHostkey(entry: XmlElement): string {
  const keyType = childOf(childOf(entry, 'default-hostkey'), 'key-type')
  if (!keyType) return ''
  const all = childOf(keyType, 'all')
  if (all) return 'all'
  const ecdsa = childOf(keyType, 'ECDSA')
  if (ecdsa) return `ECDSA:${ecdsa.text?.trim() || '256'}`
  const rsa = childOf(keyType, 'RSA')
  if (rsa) return `RSA:${rsa.text?.trim() || '2048'}`
  return ''
}
function readSshData(entry: XmlElement): SshProfileData {
  const rekey = childOf(entry, 'session-rekey')
  return {
    ciphers: readMembers(entry, 'ciphers'),
    macs: readMembers(entry, 'mac'),
    kexs: readMembers(entry, 'kex'),
    hostkey: readHostkey(entry),
    data: textOf(rekey, 'data') || 'default',
    interval: textOf(rekey, 'interval') || 'default',
    packets: textOf(rekey, 'packets') || 'default'
  }
}
function emptyEditor(kind: SshProfileKind): SshEditor {
  return {
    isNew: true,
    originalName: '',
    name: '',
    kind,
    ciphers: [],
    macs: [],
    kexs: [],
    hostkey: '',
    data: 'default',
    interval: 'default',
    packets: 'default'
  }
}
function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}
function setMembers(parent: XmlElement, tag: string, values: string[]): void {
  removeChildren(parent, tag)
  if (values.length === 0) return
  const node = emptyElement(tag)
  for (const value of [...new Set(values)]) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  parent.children.push(node)
}
function applySsh(editor: SshEditor): XmlElement {
  const name = editor.name.trim()
  const entry = editor.entry ? cloneElement(editor.entry) : emptyElement('entry', { name })
  entry.attributes = { ...entry.attributes, name }
  setMembers(entry, 'ciphers', editor.ciphers)
  setMembers(entry, 'mac', editor.macs)
  setMembers(entry, 'kex', editor.kexs)
  removeChildren(entry, 'default-hostkey')
  if (editor.hostkey) {
    const hostkey = emptyElement('default-hostkey')
    const keyType = emptyElement('key-type')
    if (editor.hostkey === 'all') {
      keyType.children.push(emptyElement('all'))
    } else {
      const [type, size] = editor.hostkey.split(':')
      const value = emptyElement(type === 'ECDSA' ? 'ECDSA' : 'RSA')
      value.text = size || (type === 'ECDSA' ? '256' : '2048')
      keyType.children.push(value)
    }
    hostkey.children.push(keyType)
    entry.children.push(hostkey)
  }
  removeChildren(entry, 'session-rekey')
  const rekey = emptyElement('session-rekey')
  for (const [tag, value] of [['data', editor.data], ['interval', editor.interval], ['packets', editor.packets]] as const) {
    const node = emptyElement(tag)
    node.text = value || 'default'
    rekey.children.push(node)
  }
  entry.children.push(rekey)
  return entry
}
function validateSsh(editor: SshEditor, isEnglish: boolean, allNames: string[], totalCount: number): string {
  const name = editor.name.trim()
  if (!name) return isEnglish ? 'Name is required.' : '名称为必填项。'
  if (name.length > 31) return isEnglish ? 'Name must be at most 31 characters.' : '名称最多 31 个字符。'
  if (!/^[a-zA-Z][0-9a-zA-Z._-]*$/.test(name)) return isEnglish ? 'Name must begin with a letter and may contain letters, digits, dots, underscores, or hyphens.' : '名称必须以字母开头，只能包含字母、数字、点、下划线或连字符。'
  if (allNames.some((existing) => existing === name && (editor.isNew || name !== editor.originalName))) return isEnglish ? `An SSH service profile named “${name}” already exists.` : `已存在名为“${name}”的 SSH 服务配置文件。`
  if (editor.isNew && totalCount >= 4) return isEnglish ? 'At most four SSH service profiles are allowed.' : '最多允许 4 个 SSH 服务配置文件。'
  for (const [label, values] of [['Ciphers', editor.ciphers], ['MAC', editor.macs], ['KEX', editor.kexs]] as Array<[string, string[]]>) {
    if (new Set(values).size !== values.length) return isEnglish ? `${label} contains duplicate values.` : `${label} 中存在重复值。`
  }
  return ''
}

function EnumListEditor({ title, values, options, onChange, isEnglish }: {
  title: string
  values: string[]
  options: string[]
  onChange: (values: string[]) => void
  isEnglish: boolean
}): JSX.Element {
  const [selected, setSelected] = useState<number[]>([])
  const available = options.filter((option) => !values.includes(option))
  const allSelected = values.length > 0 && selected.length === values.length
  const toggle = (index: number, checked: boolean): void => setSelected((current) => checked ? [...new Set([...current, index])] : current.filter((item) => item !== index))
  const add = (): void => {
    const next = available[0] ?? options[0]
    if (!next) return
    onChange([...values, next])
  }
  const remove = (): void => {
    if (selected.length === 0) return
    onChange(values.filter((_, index) => !selected.includes(index)))
    setSelected([])
  }
  const move = (direction: -1 | 1): void => {
    if (selected.length === 0) return
    const next = [...values]
    const nextSelected = new Set(selected)
    const indexes = [...selected].sort((left, right) => direction < 0 ? left - right : right - left)
    for (const index of indexes) {
      const target = index + direction
      if (target < 0 || target >= next.length || nextSelected.has(target)) continue
      ;[next[index], next[target]] = [next[target], next[index]]
      nextSelected.delete(index)
      nextSelected.add(target)
    }
    onChange(next)
    setSelected([...nextSelected].sort((left, right) => left - right))
  }
  return (
    <div className="cwui-ssh-enum">
      <div className="cwui-ssh-enum-title">{title}</div>
      <div className="cwui-ssh-enum-table-wrap">
        <table className="cwui-ssh-enum-table">
          <thead><tr><th className="cwui-ssh-enum-check"><input type="checkbox" checked={allSelected} aria-label={isEnglish ? `Select all ${title}` : `全选 ${title}`} onChange={(event) => setSelected(event.target.checked ? values.map((_, index) => index) : [])} /></th><th>{title.toUpperCase()}</th></tr></thead>
          <tbody>
            {values.length === 0 ? <tr><td colSpan={2} className="cwui-ssh-enum-empty" /></tr> : values.map((value, index) => (
              <tr key={`${value}-${index}`}>
                <td><input type="checkbox" checked={selected.includes(index)} aria-label={`${title} ${value}`} onChange={(event) => toggle(index, event.target.checked)} /></td>
                <td>
                  <select className="cwui-select" value={value} aria-label={`${title} ${index + 1}`} onChange={(event) => onChange(values.map((item, itemIndex) => itemIndex === index ? event.target.value : item))}>
                    {[...new Set([...options, ...(value ? [value] : [])])].map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="cwui-ssh-enum-toolbar">
        <button type="button" className="cwui-ssh-tbtn" onClick={add} disabled={available.length === 0}><CirclePlus size={13} />{isEnglish ? 'Add' : '添加'}</button>
        <button type="button" className="cwui-ssh-tbtn" onClick={remove} disabled={selected.length === 0}><CircleMinus size={13} />{isEnglish ? 'Delete' : '删除'}</button>
        <button type="button" className="cwui-ssh-tbtn" onClick={() => move(-1)} disabled={selected.length === 0}><ArrowUp size={13} />{isEnglish ? 'Move Up' : '上移'}</button>
        <button type="button" className="cwui-ssh-tbtn" onClick={() => move(1)} disabled={selected.length === 0}><ArrowDown size={13} />{isEnglish ? 'Move Down' : '下移'}</button>
      </div>
    </div>
  )
}

export function ClassicSshServiceProfilePage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<Record<SshProfileKind, XmlElement[]>>({ mgmt: [], ha: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Record<SshProfileKind, string[]>>({ mgmt: [], ha: [] })
  const [editor, setEditor] = useState<SshEditor | null>(null)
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
        const [mgmtResult, haResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE.mgmt })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE.ha })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const parseEntries = (raw: string, kind: SshProfileKind): XmlElement[] => (parseConfigResponse(raw, STEPS[kind])?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
        setEntries({ mgmt: parseEntries(mgmtResult.raw, 'mgmt'), ha: parseEntries(haResult.raw, 'ha') })
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries({ mgmt: [], ha: [] })
        else {
          setError(messageOf(loadError))
          setEntries({ mgmt: [], ha: [] })
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [reloadKey])

  const rowsByKind = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const make = (kind: SshProfileKind): SshProfileRow[] => [...entries[kind]]
      .sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
      .map((entry) => {
        const name = entry.attributes.name ?? ''
        return { key: name, name, kind, entry, data: readSshData(entry) }
      })
      .filter((row) => !needle || [row.name, row.data.ciphers.join(' '), row.data.macs.join(' '), row.data.kexs.join(' '), row.data.hostkey].join(' ').toLowerCase().includes(needle))
    return { mgmt: make('mgmt'), ha: make('ha') }
  }, [entries, query])

  const selectedEntries = (kind: SshProfileKind): XmlElement[] => entries[kind].filter((entry) => selected[kind].includes(entry.attributes.name ?? ''))
  const columns = useMemo(() => [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 160, render: (row: SshProfileRow) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'cipher', label: isEnglish ? 'CIPHER' : '加密算法', width: 175, render: (row: SshProfileRow) => row.data.ciphers.join(', ') || '—' },
    { key: 'mac', label: 'MAC', width: 145, render: (row: SshProfileRow) => row.data.macs.join(', ') || '—' },
    { key: 'kex', label: 'KEX', width: 185, render: (row: SshProfileRow) => row.data.kexs.join(', ') || '—' },
    { key: 'hostkey', label: isEnglish ? 'HOSTKEY' : '主机密钥', width: 115, render: (row: SshProfileRow) => hostkeyLabel(row.data.hostkey, isEnglish) },
    { key: 'data', label: isEnglish ? 'DATA' : '数据 (MB)', width: 90, render: (row: SshProfileRow) => row.data.data },
    { key: 'interval', label: isEnglish ? 'INTERVAL (SEC)' : '间隔 (秒)', width: 105, render: (row: SshProfileRow) => row.data.interval },
    { key: 'packets', label: isEnglish ? 'PACKETS' : '数据包', width: 90, render: (row: SshProfileRow) => row.data.packets }
  ], [isEnglish])

  function hostkeyLabel(value: string, english: boolean): string {
    if (!value) return english ? 'None' : '无'
    if (value === 'all') return 'all'
    return value.replace(':', ' ')
  }
  const openCreate = (kind: SshProfileKind): void => {
    setEditor(emptyEditor(kind))
    setFormError('')
  }
  const openEdit = (row: SshProfileRow): void => {
    setEditor({ ...row.data, isNew: false, originalName: row.name, name: row.name, kind: row.kind, entry: row.entry })
    setFormError('')
  }
  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }
  const updateEditor = (patch: Partial<SshEditor>): void => {
    setEditor((current) => current ? { ...current, ...patch } : current)
    setFormError('')
  }
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const validationError = validateSsh(editor, isEnglish, entries[editor.kind].map((entry) => entry.attributes.name ?? ''), entries[editor.kind].length)
    if (validationError) { setFormError(validationError); return }
    setSaving(true)
    setFormError('')
    try {
      const entry = applySsh(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: BASE[editor.kind], element: serializeElement(entry) }
        : { action: 'edit', xpath: `${BASE[editor.kind]}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew ? (isEnglish ? `SSH service profile “${editor.name.trim()}” created (not yet committed).` : `已创建 SSH 服务配置文件“${editor.name.trim()}”（尚未提交）。`) : (isEnglish ? `SSH service profile “${editor.name.trim()}” saved (not yet committed).` : `已保存 SSH 服务配置文件“${editor.name.trim()}”（尚未提交）。`), 'success')
      setEditor(null)
      setSelected((current) => ({ ...current, [editor.kind]: [] }))
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally { setSaving(false) }
  }
  const deleteSelected = async (kind: SshProfileKind): Promise<void> => {
    if (offline) return
    const targets = selectedEntries(kind)
    if (targets.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete SSH Service Profile' : '删除 SSH 服务配置文件',
      message: targets.length === 1 ? (isEnglish ? `Delete SSH service profile “${targets[0].attributes.name}”?` : `确定删除 SSH 服务配置文件“${targets[0].attributes.name}”吗？`) : (isEnglish ? `Delete ${targets.length} selected SSH service profiles?` : `确定删除选中的 ${targets.length} 个 SSH 服务配置文件吗？`),
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of targets) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE[kind]}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? 'SSH service profile deleted (not yet committed).' : '已删除 SSH 服务配置文件（尚未提交）。', 'success')
      setSelected((current) => ({ ...current, [kind]: [] }))
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (kind: SshProfileKind): void => {
    const header = ['Name', 'Cipher', 'MAC', 'KEX', 'Hostkey', 'Data (MB)', 'Interval (sec)', 'Packets']
    const lines = rowsByKind[kind].map((row) => [row.name, row.data.ciphers.join(' '), row.data.macs.join(' '), row.data.kexs.join(' '), hostkeyLabel(row.data.hostkey, isEnglish), row.data.data, row.data.interval, row.data.packets].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    downloadTextFile(`${kind === 'mgmt' ? 'management' : 'ha'}-ssh-service-profiles.csv`, [header.join(','), ...lines].join('\r\n'), 'text/csv;charset=utf-8')
  }
  const selectOptions = (options: string[], current: string): string[] => [...new Set([...options, ...(current ? [current] : [])])]
  const renderSection = (kind: SshProfileKind): JSX.Element => {
    const title = kind === 'mgmt' ? (isEnglish ? 'Management - Server Profiles' : '管理 - 服务器配置文件') : (isEnglish ? 'HA Profiles' : 'HA 配置文件')
    const groups = [
      { columns: columns.slice(0, 5) },
      { label: isEnglish ? 'Session' : '会话', columns: columns.slice(5, 8) }
    ]
    const sectionActions = [
      { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: () => openCreate(kind), disabled: offline || entries[kind].length >= 4 },
      { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(kind), disabled: offline || selected[kind].length === 0 },
      { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: () => exportCsv(kind) }
    ]
    return (
      <section className="cwui-ssh-section">
        <div className="cwui-ssh-section-heading">{title}</div>
        <CwGrid
          groups={groups}
          rows={rowsByKind[kind]}
          rowKey={(row) => row.key}
          selectedKeys={selected[kind]}
          onSelectKeys={(keys) => setSelected((current) => ({ ...current, [kind]: keys }))}
          loading={loading}
          isEnglish={isEnglish}
          wrapHeaders
        />
        <CwActionBar actions={sectionActions} />
      </section>
    )
  }

  const hostkeyOptions = HOSTKEYS.map((value) => ({ value, label: hostkeyLabel(value, isEnglish) }))
  return (
    <div className="cwui-page cwui-ssh-service-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：SSH 服务配置文件编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load SSH service profiles: ' : 'SSH 服务配置文件读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rowsByKind.mgmt.length + rowsByKind.ha.length} isEnglish={isEnglish} /></div>
      {renderSection('mgmt')}
      {renderSection('ha')}
      {editor ? (
        <CwDialog
          title={editor.kind === 'mgmt' ? (isEnglish ? 'Management - Server Profiles' : '管理 - 服务器配置文件') : (isEnglish ? 'HA Profiles' : 'HA 配置文件')}
          isEnglish={isEnglish}
          onCancel={closeEditor}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
          width={800}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-ssh-profile-name" className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <div className="cwui-ssh-editor-layout">
              <EnumListEditor title={isEnglish ? 'Ciphers' : '加密算法'} values={editor.ciphers} options={CIPHERS} onChange={(ciphers) => updateEditor({ ciphers })} isEnglish={isEnglish} />
              <EnumListEditor title={isEnglish ? 'KEX' : 'KEX'} values={editor.kexs} options={KEXS} onChange={(kexs) => updateEditor({ kexs })} isEnglish={isEnglish} />
              <EnumListEditor title={isEnglish ? 'MAC' : 'MAC'} values={editor.macs} options={MACS} onChange={(macs) => updateEditor({ macs })} isEnglish={isEnglish} />
              <div className="cwui-ssh-editor-side">
                <CwFormRow label={isEnglish ? 'Hostkey' : '主机密钥'}>
                  <select id="cw-ssh-profile-hostkey" className="cwui-select" value={editor.hostkey} onChange={(event) => updateEditor({ hostkey: event.target.value })}>
                    <option value="">{isEnglish ? 'Select...' : '请选择...'}</option>
                    {hostkeyOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </CwFormRow>
                <fieldset className="cwui-fieldset">
                  <legend>{isEnglish ? 'Session' : '会话'}</legend>
                  <CwFormRow label={isEnglish ? 'Data (MB)' : '数据 (MB)'}>
                    <select id="cw-ssh-profile-data" className="cwui-select" value={editor.data} onChange={(event) => updateEditor({ data: event.target.value })}>
                      {selectOptions(DATA_VALUES, editor.data).map((value) => <option key={value} value={value}>{value}</option>)}
                    </select>
                  </CwFormRow>
                  <CwFormRow label={isEnglish ? 'Interval (sec)' : '间隔 (秒)'}>
                    <select id="cw-ssh-profile-interval" className="cwui-select" value={editor.interval} onChange={(event) => updateEditor({ interval: event.target.value })}>
                      {selectOptions(INTERVAL_VALUES, editor.interval).map((value) => <option key={value} value={value}>{value}</option>)}
                    </select>
                  </CwFormRow>
                  <CwFormRow label={isEnglish ? 'Packets' : '数据包'}>
                    <select id="cw-ssh-profile-packets" className="cwui-select" value={editor.packets} onChange={(event) => updateEditor({ packets: event.target.value })}>
                      {selectOptions(PACKETS_VALUES, editor.packets).map((value) => <option key={value} value={value}>{value}</option>)}
                    </select>
                  </CwFormRow>
                </fieldset>
              </div>
            </div>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
