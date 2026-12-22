import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleMinus,
  CirclePlus,
  Copy,
  FileDown,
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
import {
  KIND_BY_ID,
  KIND_DEFS,
  MODE_LABELS,
  MODE_LABELS_EN,
  MODE_OPTIONS,
  applyEditor,
  entriesForKind,
  entryXPath,
  nextAvailableNumber,
  readElementText,
  readIpEntries,
  readMode,
  readMtu,
  validateEditor,
  type EditorState,
  type KindDef,
  type KindId
} from './InterfacesPage'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwPageTabs,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
const INTERFACE_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'interface' }
]
type InterfaceTab = 'ethernet' | 'vlan' | 'loopback' | 'tunnel' | 'sdwan'
const TABS: Array<{ key: InterfaceTab; en: string; zh: string }> = [
  { key: 'ethernet', en: 'Ethernet', zh: '以太网' },
  { key: 'vlan', en: 'VLAN', zh: 'VLAN' },
  { key: 'loopback', en: 'Loopback', zh: '回环' },
  { key: 'tunnel', en: 'Tunnel', zh: '隧道' },
  { key: 'sdwan', en: 'SD-WAN', zh: 'SD-WAN' }
]
type InterfaceRow = {
  entry: XmlElement
  name: string
  kind: KindId
  mode: string
  ips: string[]
  mtu: string
  comment: string
}
type CreateState = { kind: KindId; number: string; mode: string }
type IfaceTab = 'config' | 'advanced'

export function ClassicInterfacesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [tree, setTree] = useState<XmlElement | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [activeTab, setActiveTab] = useState<InterfaceTab>('ethernet')
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [creating, setCreating] = useState<CreateState | null>(null)
  const [createError, setCreateError] = useState('')
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [dialogTab, setDialogTab] = useState<IfaceTab>('config')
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
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface` }))
        if (cancelled) return
        setTree(parseConfigResponse(result.raw, INTERFACE_STEPS))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setTree(null)
        else {
          setError(messageOf(loadError))
          setTree(null)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const itemsByKind = useMemo(() => {
    const result = {} as Record<KindId, XmlElement[]>
    for (const def of KIND_DEFS) result[def.id] = tree ? entriesForKind(tree, def) : []
    return result
  }, [tree])

  const rows = useMemo<InterfaceRow[]>(() => {
    const kinds: KindId[] = activeTab === 'ethernet' ? ['ethernet', 'aggregate-ethernet'] : [activeTab]
    const all: InterfaceRow[] = []
    for (const kind of kinds) {
      const def = KIND_BY_ID[kind]
      for (const entry of itemsByKind[kind]) {
        const name = entry.attributes.name ?? ''
        const mode = def.supportsMode ? readMode(entry) : 'units'
        all.push({ entry, name, kind, mode, ips: readIpEntries(entry, def, mode).map((item) => item.attributes.name ?? '').filter(Boolean), mtu: readMtu(entry, def, mode), comment: readElementText(entry, 'comment') })
      }
    }
    const needle = query.trim().toLowerCase()
    const sorted = all.sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, kindLabel(row.kind), MODE_LABELS[row.mode] ?? row.mode, MODE_LABELS_EN[row.mode] ?? row.mode, row.ips.join(' '), row.mtu, row.comment].join(' ').toLowerCase().includes(needle))
  }, [activeTab, itemsByKind, query])
  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const kindLabel = (kind: KindId): string => (isEnglish ? KIND_BY_ID[kind].titleEn : KIND_BY_ID[kind].title)
  const modeLabel = (mode: string): string => (isEnglish ? MODE_LABELS_EN[mode] ?? mode : MODE_LABELS[mode] ?? mode)

  const openCreate = (kind: KindId): void => {
    const def = KIND_BY_ID[kind]
    setCreating({ kind, number: String(nextAvailableNumber(def, itemsByKind[kind])), mode: 'layer3' })
    setCreateError('')
  }
  const generatedName = (): string => {
    if (!creating) return ''
    const def = KIND_BY_ID[creating.kind]
    const value = Number(creating.number)
    return Number.isInteger(value) && value >= def.valueMin && value <= def.valueMax ? def.valueName(value) : ''
  }
  const openEditorForCreation = (): void => {
    if (!creating) return
    const def = KIND_BY_ID[creating.kind]
    const value = Number(creating.number)
    if (!Number.isInteger(value) || value < def.valueMin || value > def.valueMax) {
      setCreateError(isEnglish ? `${def.valueLabel} must be an integer between ${def.valueMin} and ${def.valueMax}.` : `${def.valueLabel}必须是 ${def.valueMin}–${def.valueMax} 之间的整数。`)
      return
    }
    const name = def.valueName(value)
    if (itemsByKind[creating.kind].some((entry) => entry.attributes.name === name)) {
      setCreateError(isEnglish ? `${name} already exists; choose another ${def.valueLabel}.` : `${name} 已存在，请更换${def.valueLabel}。`)
      return
    }
    const entry = emptyElement('entry', { name })
    const mode = def.supportsMode ? creating.mode : 'units'
    if (def.supportsMode) entry.children.push(emptyElement(mode))
    setEditor({ kind: creating.kind, isNew: true, name, mode, entry, ipEntries: [], mtu: '', comment: '' })
    setCreating(null)
    setDialogTab('config')
    setDirty(false)
    setFormError('')
  }
  const openEdit = (row: InterfaceRow): void => {
    const def = KIND_BY_ID[row.kind]
    setEditor({
      kind: row.kind, isNew: false, name: row.name, mode: def.supportsMode ? readMode(row.entry) : 'units',
      entry: cloneElement(row.entry), ipEntries: readIpEntries(row.entry, def, def.supportsMode ? readMode(row.entry) : 'units'), mtu: row.mtu, comment: row.comment
    })
    setDialogTab('config')
    setDirty(false)
    setFormError('')
  }
  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    const row = selectedRows[0]
    const def = KIND_BY_ID[row.kind]
    const nextNumber = nextAvailableNumber(def, itemsByKind[row.kind])
    const name = def.valueName(nextNumber)
    if (itemsByKind[row.kind].some((item) => item.attributes.name === name)) return
    const entry = cloneElement(row.entry)
    entry.attributes.name = name
    setEditor({ kind: row.kind, isNew: true, name, mode: def.supportsMode ? readMode(row.entry) : 'units', entry, ipEntries: readIpEntries(row.entry, def, def.supportsMode ? readMode(row.entry) : 'units'), mtu: row.mtu, comment: row.comment })
    setDialogTab('config')
    setDirty(false)
    setFormError('')
  }
  const updateEditor = (patch: Partial<EditorState>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this interface will be lost on close.' : '当前接口的修改尚未保存，关闭后会丢失。',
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
    const validation = validateEditor(editor)
    if (validation) {
      setFormError(validation)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const def = KIND_BY_ID[editor.kind]
      const entry = applyEditor(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: def.units ? `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface/${def.id}/units` : `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface/${def.id}`, element: serializeElement(entry) }
        : { action: 'edit', xpath: entryXPath(def, editor.name), element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `Interface “${editor.name}” created (not yet committed).` : `已创建接口“${editor.name}”（尚未提交）。`
        : isEnglish ? `Interface “${editor.name}” saved (not yet committed).` : `已保存接口“${editor.name}”（尚未提交）。`, 'success')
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
      title: isEnglish ? 'Delete Interface' : '删除接口',
      message: selectedRows.length === 1
        ? isEnglish ? `Delete interface “${selectedRows[0].name}”?` : `确定删除接口“${selectedRows[0].name}”吗？`
        : isEnglish ? `Delete ${selectedRows.length} selected interfaces?` : `确定删除选中的 ${selectedRows.length} 个接口吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) {
        const def = KIND_BY_ID[row.kind]
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(def, row.name) }))
      }
      notify(isEnglish ? `${selectedRows.length} interface(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个接口（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Interface', 'Interface Type', 'Management Profile', 'Link State', 'IP Address', 'Virtual Router', 'Tag', 'VLAN / Virtual Wire', 'Security Zone', 'SD-WAN Interface Profile', 'Upstream NAT', 'Features', 'Comment']
    const lines = rows.map((row) => [row.name, kindLabel(row.kind), '', '', row.ips.join('; '), '', '', '', '', '', '', '', row.comment].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'interfaces.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'INTERFACE' : '接口', width: 140, render: (row: InterfaceRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'type', label: isEnglish ? 'INTERFACE TYPE' : '接口类型', width: 120, render: (row: InterfaceRow) => KIND_BY_ID[row.kind].supportsMode ? modeLabel(row.mode) : 'Layer3' },
    { key: 'mgmt', label: isEnglish ? 'MANAGEMENT PROFILE' : '管理配置', width: 130, render: () => '—' },
    { key: 'link', label: isEnglish ? 'LINK STATE' : '链路状态', width: 90, render: () => '—' },
    { key: 'ip', label: isEnglish ? 'IP ADDRESS' : 'IP 地址', width: 160, render: (row: InterfaceRow) => row.ips.join(', ') || 'none' },
    { key: 'vr', label: isEnglish ? 'VIRTUAL ROUTER' : '虚拟路由器', width: 115, render: () => '—' },
    { key: 'tag', label: 'TAG', width: 70, render: () => '—' },
    { key: 'vlan', label: isEnglish ? 'VLAN / VIRTUAL-WIRE' : 'VLAN / 虚拟线', width: 135, render: () => '—' },
    { key: 'zone', label: isEnglish ? 'SECURITY ZONE' : '安全域', width: 115, render: () => '—' },
    { key: 'sdwan', label: isEnglish ? 'SD-WAN INTERFACE PROFILE' : 'SD-WAN 接口配置', width: 145, render: () => '—' },
    { key: 'upnat', label: isEnglish ? 'UPSTREAM NAT' : '上游 NAT', width: 105, render: () => '—' },
    { key: 'features', label: isEnglish ? 'FEATURES' : '功能', width: 110, render: () => '—' },
    { key: 'comment', label: isEnglish ? 'COMMENT' : '备注', width: 220, render: (row: InterfaceRow) => row.comment || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add Interface' : '添加接口', icon: <CirclePlus size={14} />, onClick: () => openCreate(activeTab === 'ethernet' ? 'ethernet' : activeTab), disabled: offline },
    ...(activeTab === 'ethernet' ? [{ key: 'aggregate', label: isEnglish ? 'Add Aggregate Group' : '添加聚合组', icon: <CirclePlus size={14} />, onClick: () => openCreate('aggregate-ethernet'), disabled: offline }] : []),
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedRows.length !== 1 },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  const editorDef = editor ? KIND_BY_ID[editor.kind] : null
  const allowsIps = editor && editorDef ? !editorDef.supportsMode || editor.mode === 'layer3' : false
  const createDef = creating ? KIND_BY_ID[creating.kind] : null
  const dialogTitle = editor ? (isEnglish ? `${kindLabel(editor.kind)} Interface` : `${kindLabel(editor.kind)} 接口`) : ''

  return (
    <div className="cwui-page cwui-iface-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：接口编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load interfaces: ' : '接口读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <CwPageTabs items={TABS.map((tab) => ({ key: tab.key, label: isEnglish ? tab.en : tab.zh }))} active={activeTab} onChange={(key) => { setActiveTab(key as InterfaceTab); setQuery(''); setSelectedKeys([]) }} />
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {creating && createDef ? (
        <CwDialog
          title={isEnglish ? (creating.kind === 'aggregate-ethernet' ? 'Add Aggregate Group' : 'Add Interface') : (creating.kind === 'aggregate-ethernet' ? '添加聚合组' : '添加接口')}
          isEnglish={isEnglish}
          onCancel={() => setCreating(null)}
          onConfirm={openEditorForCreation}
          confirmDisabled={!generatedName()}
          width={500}
        >
          <div className="cwui-form">
            <CwFormRow label={createDef.valueLabel}>
              <input id="cw-iface-number" className="cwui-input" value={creating.number} inputMode="numeric" maxLength={4} spellCheck={false} onChange={(event) => { setCreating({ ...creating, number: event.target.value.replace(/[^\d]/g, '') }); setCreateError('') }} />
            </CwFormRow>
            {createDef.supportsMode ? (
              <CwFormRow label={isEnglish ? 'Interface Type' : '接口类型'}>
                <select id="cw-iface-mode" className="cwui-select" value={creating.mode} onChange={(event) => setCreating({ ...creating, mode: event.target.value })}>
                  {MODE_OPTIONS.map((option) => <option key={option.id} value={option.id}>{isEnglish ? option.labelEn : option.label}</option>)}
                </select>
              </CwFormRow>
            ) : null}
            <CwFormRow label={isEnglish ? 'Generated Name' : '生成的接口名'}>
              <input id="cw-iface-preview" className="cwui-input" value={generatedName()} disabled />
            </CwFormRow>
            <div className="cwui-form-note">{isEnglish ? createDef.valueHint : createDef.valueHint}</div>
            {createError ? <div className="cwui-form-error">{createError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
      {editor && editorDef ? (
        <CwDialog
          title={dialogTitle}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
          width={740}
        >
          <div className="cwui-dialog-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={dialogTab === 'config'} className={`cwui-dialog-tab ${dialogTab === 'config' ? 'is-active' : ''}`} onClick={() => setDialogTab('config')}>{isEnglish ? 'Config' : '配置'}</button>
            <button type="button" role="tab" aria-selected={dialogTab === 'advanced'} className={`cwui-dialog-tab ${dialogTab === 'advanced' ? 'is-active' : ''}`} onClick={() => setDialogTab('advanced')}>{isEnglish ? 'Advanced' : '高级'}</button>
          </div>
          {dialogTab === 'config' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Interface Name' : '接口名称'}>
                <input id="cw-iface-name" className="cwui-input" value={editor.name} disabled />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Comment' : '备注'}>
                <input id="cw-iface-comment" className="cwui-input" value={editor.comment} maxLength={255} spellCheck={false} onChange={(event) => updateEditor({ comment: event.target.value })} />
              </CwFormRow>
              {editorDef.supportsMode ? (
                <CwFormRow label={isEnglish ? 'Interface Type' : '接口类型'}>
                  <select id="cw-iface-edit-mode" className="cwui-select" value={editor.mode} onChange={(event) => updateEditor({ mode: event.target.value })}>
                    {MODE_OPTIONS.map((option) => <option key={option.id} value={option.id}>{isEnglish ? option.labelEn : option.label}</option>)}
                  </select>
                </CwFormRow>
              ) : null}
              {formError ? <div className="cwui-form-error">{formError}</div> : null}
            </div>
          ) : null}
          {dialogTab === 'advanced' ? (
            <div className="cwui-form">
              {!allowsIps ? (
                <div className="cwui-form-note">{isEnglish ? 'IPv4 addresses are only available in Layer3 mode or on logical interfaces.' : '仅 Layer3 模式或逻辑接口支持配置 IPv4 地址。'}</div>
              ) : (
                <>
                  <div className="cwui-section-title">{isEnglish ? 'IPv4 Addresses' : 'IPv4 地址'}</div>
                  <div className="cwui-auth-grid-wrap">
                    <table className="cwui-auth-grid cwui-iface-ip-grid">
                      <thead><tr><th>{isEnglish ? 'IPV4 ADDRESS / ADDRESS OBJECT' : 'IPv4 地址 / 地址对象'}</th><th /></tr></thead>
                      <tbody>
                        {editor.ipEntries.length === 0 ? <tr><td colSpan={2} className="cwui-auth-empty" /></tr> : editor.ipEntries.map((item, index) => (
                          <tr key={index}>
                            <td><input className="cwui-input" value={item.attributes.name ?? ''} aria-label={isEnglish ? `IPv4 address ${index + 1}` : `IPv4 地址 ${index + 1}`} placeholder="192.168.240.1/24" spellCheck={false} onChange={(event) => { const next = editor.ipEntries.map((ip, ipIndex) => ipIndex === index ? { ...ip, attributes: { ...ip.attributes, name: event.target.value } } : ip); updateEditor({ ipEntries: next }) }} /></td>
                            <td><button type="button" className="cwui-icon-btn" title={isEnglish ? 'Remove' : '移除'} onClick={() => updateEditor({ ipEntries: editor.ipEntries.filter((_, ipIndex) => ipIndex !== index) })}><Trash2 size={13} /></button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <button type="button" className="cwui-btn" id="cw-iface-add-ip" onClick={() => updateEditor({ ipEntries: [...editor.ipEntries, emptyElement('entry', { name: '' })] })}><CirclePlus size={12} />{isEnglish ? 'Add IPv4 Address' : '添加 IPv4 地址'}</button>
                  <CwFormRow label="MTU">
                    <input id="cw-iface-mtu" className="cwui-input" value={editor.mtu} inputMode="numeric" placeholder="1500" onChange={(event) => updateEditor({ mtu: event.target.value.replace(/[^\d]/g, '') })} />
                  </CwFormRow>
                  <div className="cwui-form-note">{isEnglish ? 'Optional, 576–9216.' : '可选，576–9216。'}</div>
                </>
              )}
              {formError ? <div className="cwui-form-error">{formError}</div> : null}
            </div>
          ) : null}
        </CwDialog>
      ) : null}
    </div>
  )
}
