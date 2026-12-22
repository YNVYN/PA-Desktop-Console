import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleMinus,
  CirclePlus,
  Copy,
  FileDown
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
type RegionRow = { entry: XmlElement; name: string; addresses: string[]; latitude: string; longitude: string }
type RegionEditor = { isNew: boolean; originalName: string; name: string; addresses: string[]; latitude: string; longitude: string; entry: XmlElement | null }

function readRegion(entry: XmlElement): { addresses: string[]; latitude: string; longitude: string } {
  const geo = entry.children.find((child) => child.tag === 'geo-location')
  return {
    addresses: (entry.children.find((child) => child.tag === 'address')?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean),
    latitude: geo?.children.find((child) => child.tag === 'latitude')?.text?.trim() ?? '',
    longitude: geo?.children.find((child) => child.tag === 'longitude')?.text?.trim() ?? ''
  }
}
function applyRegion(editor: RegionEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['geo-location', 'address'].includes(child.tag))
  if (editor.latitude.trim() || editor.longitude.trim()) {
    const geo = emptyElement('geo-location')
    if (editor.latitude.trim()) { const n = emptyElement('latitude'); n.text = editor.latitude.trim(); geo.children.push(n) }
    if (editor.longitude.trim()) { const n = emptyElement('longitude'); n.text = editor.longitude.trim(); geo.children.push(n) }
    entry.children.push(geo)
  }
  if (editor.addresses.length > 0) {
    const node = emptyElement('address')
    for (const address of editor.addresses) { const member = emptyElement('member'); member.text = address; node.children.push(member) }
    entry.children.push(node)
  }
  return entry
}
function validRegionAddress(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  const [address, mask, extra] = trimmed.split('/')
  if (extra !== undefined) return false
  if (address.includes(':')) {
    if (!/^[0-9a-fA-F:]+$/.test(address)) return false
    return mask === undefined || (/^\d+$/.test(mask) && Number(mask) >= 0 && Number(mask) <= 128)
  }
  const parts = address.split('.')
  if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)) return false
  return mask === undefined || (/^\d+$/.test(mask) && Number(mask) >= 0 && Number(mask) <= 32)
}
function validCoordinate(value: string, min: number, max: number): boolean {
  if (!value.trim()) return true
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= min && parsed <= max
}

export function ClassicRegionsPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'region' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/region`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<RegionEditor | null>(null)
  const [addressInput, setAddressInput] = useState('')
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
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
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
    const sorted = entries.map((entry) => ({ entry, name: entry.attributes.name ?? '', ...readRegion(entry) } as RegionRow)).sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, row.addresses.join(' '), row.latitude, row.longitude].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedEntries = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedEntries.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', addresses: [], latitude: '', longitude: '', entry: null })
    setAddressInput('')
    setFormError('')
    setDirty(false)
  }
  const openEdit = (row: RegionRow): void => {
    setEditor({ isNew: false, originalName: row.name, name: row.name, addresses: [...row.addresses], latitude: row.latitude, longitude: row.longitude, entry: cloneElement(row.entry) })
    setAddressInput('')
    setFormError('')
    setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedEntries.length !== 1) return
    const row = selectedEntries[0]
    const name = uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 63)
    setEditor({ isNew: true, originalName: '', name, addresses: [...row.addresses], latitude: row.latitude, longitude: row.longitude, entry: null })
    setAddressInput('')
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<RegionEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const addAddress = (): void => {
    if (!editor) return
    const value = addressInput.trim()
    if (!value) return
    if (!validRegionAddress(value)) {
      setFormError(isEnglish ? 'Enter a valid IPv4/IPv6 address or network, for example 192.168.1.0/24.' : '请输入有效的 IPv4/IPv6 地址或网络，例如 192.168.1.0/24。')
      return
    }
    if (!editor.addresses.includes(value)) updateEditor({ addresses: [...editor.addresses, value] })
    setAddressInput('')
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this region will be lost on close.' : '当前区域的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a region name.' : '请输入区域名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]{1,63}$/.test(name)) {
      setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A region with this name already exists.' : '已存在同名区域。')
      return
    }
    if (!validCoordinate(editor.latitude, -90, 90)) {
      setFormError(isEnglish ? 'Latitude must be between -90 and 90.' : '纬度必须在 -90 到 90 之间。')
      return
    }
    if (!validCoordinate(editor.longitude, -180, 180)) {
      setFormError(isEnglish ? 'Longitude must be between -180 and 180.' : '经度必须在 -180 到 180 之间。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyRegion(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `Region “${name}” created (not yet committed).` : `已创建区域“${name}”（尚未提交）。`
        : isEnglish ? `Region “${name}” saved (not yet committed).` : `已保存区域“${name}”（尚未提交）。`, 'success')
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
      title: isEnglish ? 'Delete Region' : '删除区域',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete region “${selectedEntries[0].name}”?` : `确定删除区域“${selectedEntries[0].name}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected regions?` : `确定删除选中的 ${selectedEntries.length} 个区域吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} region(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个区域（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'IP', 'Latitude', 'Longitude']
    const lines = rows.map((row) => [row.name, vsysName, row.addresses.join('; '), row.latitude, row.longitude].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'regions.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 260, render: (row: RegionRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 260, render: () => vsysName },
    { key: 'ip', label: 'IP', width: 420, render: (row: RegionRow) => row.addresses.join(', ') || '—' },
    { key: 'latitude', label: isEnglish ? 'LATITUDE' : '纬度', width: 220, render: (row: RegionRow) => row.latitude || '—' },
    { key: 'longitude', label: isEnglish ? 'LONGITUDE' : '经度', width: 220, render: (row: RegionRow) => row.longitude || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedEntries.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-regions-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：区域编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load regions: ' : '区域读取失败：'}{error}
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
          title={isEnglish ? 'Region' : '区域'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={460}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-region-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Latitude' : '纬度'}>
              <input id="cw-region-lat" className="cwui-input" value={editor.latitude} placeholder="-90.0 to 90.0" spellCheck={false} onChange={(event) => updateEditor({ latitude: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Longitude' : '经度'}>
              <input id="cw-region-long" className="cwui-input" value={editor.longitude} placeholder="-180.0 to 180.0" spellCheck={false} onChange={(event) => updateEditor({ longitude: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'IP Addresses' : 'IP 地址'}>
              <div className="cwui-addrg-members">
                <div className="cwui-addrg-member-grid">
                  <div className="cwui-addrg-member-head"><span />IP ADDRESS</div>
                  {editor.addresses.length === 0 ? <div className="cwui-acl-empty">{isEnglish ? 'No addresses' : '暂无地址'}</div> : editor.addresses.map((address) => (
                    <div key={address} className="cwui-addrg-member-row"><span className="cwui-region-address">{address}</span><button type="button" className="cwui-list-remove" aria-label={isEnglish ? `Remove ${address}` : `移除 ${address}`} onClick={() => updateEditor({ addresses: editor.addresses.filter((item) => item !== address) })}>×</button></div>
                  ))}
                </div>
                <div className="cwui-acl-add">
                  <input id="cw-region-address-input" className="cwui-input" value={addressInput} placeholder="192.168.1.0/24" spellCheck={false} onChange={(event) => setAddressInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addAddress() } }} />
                  <button id="cw-region-address-add" type="button" className="cwui-btn" onClick={addAddress} disabled={!addressInput.trim()}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
                </div>
              </div>
            </CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
