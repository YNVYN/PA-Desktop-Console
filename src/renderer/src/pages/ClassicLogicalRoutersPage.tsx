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
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { uniqueCopyName } from '../lib/copyName'
import {
  buildEntry,
  readVrf,
  type LrEditor
} from './LogicalRoutersPage'
import {
  collectGpInterfaceNames,
  collectTunnelNames
} from './gpShared'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
type LrTab = 'general' | 'interfaces'

export function ClassicLogicalRoutersPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'logical-router' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/logical-router`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<LrEditor | null>(null)
  const [dialogTab, setDialogTab] = useState<LrTab>('general')
  const [newInterface, setNewInterface] = useState('')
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
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']/network`
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const [result, ifaceResult, tunnelResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/interface` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/interface/tunnel/units` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const ifaceSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }]
        const tunnelSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }, { key: 'tunnel' }, { key: 'units' }]
        const names = new Set([
          ...collectGpInterfaceNames(parseConfigResponse(ifaceResult.raw, ifaceSteps)),
          ...collectTunnelNames(parseConfigResponse(tunnelResult.raw, tunnelSteps))
        ])
        setInterfaces([...names].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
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
    const sorted = [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
    return sorted.map((entry) => {
      const name = entry.attributes.name ?? ''
      const data = readVrf(entry)
      return { entry, name, vrfName: data.vrfName || 'default', interfaces: data.interfaces }
    }).filter(({ name, vrfName, interfaces }) => !needle || [name, vrfName, ...interfaces].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedEntries = useMemo(() => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')), [entries, selectedKeys])
  const hasSelection = selectedEntries.length > 0
  const interfaceOptions = useMemo(() => [...new Set([...(editor?.interfaces ?? []), ...interfaces])].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })), [editor?.interfaces, interfaces])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', interfaces: [], entry: null })
    setDialogTab('general')
    setNewInterface('')
    setFormError('')
    setDirty(false)
  }
  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    const data = readVrf(entry)
    setEditor({ isNew: false, originalName: name, name, interfaces: data.interfaces, entry: cloneElement(entry) })
    setDialogTab('general')
    setNewInterface('')
    setFormError('')
    setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedEntries.length !== 1) return
    const entry = selectedEntries[0]
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 31)
    const data = readVrf(entry)
    setEditor({ isNew: true, originalName: '', name, interfaces: data.interfaces, entry: null })
    setDialogTab('general')
    setNewInterface('')
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<LrEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this logical router will be lost on close.' : '当前逻辑路由器的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }
  const toggleInterface = (name: string, checked: boolean): void => {
    if (!editor) return
    const next = checked ? [...new Set([...editor.interfaces, name])] : editor.interfaces.filter((item) => item !== name)
    updateEditor({ interfaces: next.sort((left, right) => left.localeCompare(right, undefined, { numeric: true })) })
  }
  const addInterface = (): void => {
    if (!editor) return
    const value = newInterface.trim()
    if (!value) return
    if (!/^[A-Za-z][A-Za-z0-9._/-]*$/.test(value)) {
      setFormError(isEnglish ? 'Interface name may contain letters, numbers, ".", "_", "/" and "-".' : '接口名称仅支持字母、数字、点、下划线、斜线和短横线。')
      return
    }
    updateEditor({ interfaces: [...new Set([...editor.interfaces, value])].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })) })
    setNewInterface('')
  }
  const okDisabled = !editor || saving || !editor.name.trim()

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a logical router name.' : '请输入逻辑路由器名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]{1,31}$/.test(name)) {
      setFormError(isEnglish ? 'Logical router name must be 1–31 letters, numbers, dots, underscores or hyphens.' : '逻辑路由器名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A logical router with this name already exists.' : '已存在同名逻辑路由器。')
      return
    }
    const known = new Set([...interfaces, ...editor.interfaces])
    const missing = editor.interfaces.find((iface) => !known.has(iface))
    if (missing) {
      setFormError(isEnglish ? `Interface “${missing}” was not found on this device.` : `未在设备上找到接口“${missing}”。`)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = buildEntry({ ...editor, name })
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `Logical router “${name}” created (not yet committed).` : `已创建逻辑路由器“${name}”（尚未提交）。`
        : isEnglish ? `Logical router “${name}” saved (not yet committed).` : `已保存逻辑路由器“${name}”（尚未提交）。`, 'success')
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
      title: isEnglish ? 'Delete Logical Router' : '删除逻辑路由器',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete logical router “${selectedEntries[0].attributes.name ?? ''}”?` : `确定删除逻辑路由器“${selectedEntries[0].attributes.name ?? ''}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected logical routers?` : `确定删除选中的 ${selectedEntries.length} 个逻辑路由器吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} logical router(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个逻辑路由器（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'VRF', 'Interfaces']
    const lines = rows.map(({ name, vrfName, interfaces }) => [name, vrfName, interfaces.join('; ')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'logical-routers.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 210, render: ({ entry, name }: (typeof rows)[number]) => <button type="button" className="cwui-link" title={name} onClick={(event) => { event.stopPropagation(); openEdit(entry) }}>{name}</button> },
    { key: 'vrf', label: 'VRF', width: 150, render: ({ vrfName }: (typeof rows)[number]) => vrfName || 'default' },
    { key: 'interfaces', label: isEnglish ? 'INTERFACES' : '接口', width: 400, render: ({ interfaces }: (typeof rows)[number]) => interfaces.join(', ') || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedEntries.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-lr-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：逻辑路由器编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load logical routers: ' : '逻辑路由器读取失败：'}{error}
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
          title={isEnglish ? 'Logical Router' : '逻辑路由器'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={600}
        >
          <div className="cwui-dialog-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={dialogTab === 'general'} className={`cwui-dialog-tab ${dialogTab === 'general' ? 'is-active' : ''}`} onClick={() => setDialogTab('general')}>{isEnglish ? 'General' : '常规'}</button>
            <button type="button" role="tab" aria-selected={dialogTab === 'interfaces'} className={`cwui-dialog-tab ${dialogTab === 'interfaces' ? 'is-active' : ''}`} onClick={() => setDialogTab('interfaces')}>{isEnglish ? 'Interfaces' : '接口'}</button>
          </div>
          {dialogTab === 'general' ? (
            <div className="cwui-form">
              <CwFormRow label={isEnglish ? 'Name' : '名称'}>
                <input id="cw-lr-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" placeholder={isEnglish ? 'for example LR-BRANCH' : '例如 LR-BRANCH'} onChange={(event) => updateEditor({ name: event.target.value })} />
              </CwFormRow>
              <CwFormRow label="VRF">
                <input className="cwui-input" value="default" disabled />
              </CwFormRow>
              <div className="cwui-form-note">{isEnglish ? 'PAN-OS logical routers use the predefined "default" VRF; assign member interfaces on the Interfaces tab.' : 'PAN-OS 逻辑路由器使用预定义的 default VRF；请在接口页签分配成员接口。'}</div>
            </div>
          ) : null}
          {dialogTab === 'interfaces' ? (
            <div className="cwui-form">
              {interfaceOptions.length === 0 ? <div className="cwui-form-note">{isEnglish ? 'No interfaces available. Add an interface name below to assign it.' : '没有可用接口；可在下方添加接口名称后勾选。'}</div> : null}
              <div className="cwui-member-box">
                {interfaceOptions.length === 0 ? <div className="cwui-acl-empty">{isEnglish ? 'No interfaces' : '暂无接口'}</div> : interfaceOptions.map((name) => (
                  <label key={name} className="cwui-check cwui-member-check"><input type="checkbox" checked={editor.interfaces.includes(name)} onChange={(event) => toggleInterface(name, event.target.checked)} /><span>{name}</span></label>
                ))}
              </div>
              <div className="cwui-acl-add">
                <input id="cw-lr-new-interface" className="cwui-input" value={newInterface} placeholder={isEnglish ? 'Interface name, for example ethernet1/8' : '接口名称，例如 ethernet1/8'} spellCheck={false} onChange={(event) => setNewInterface(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addInterface() } }} />
                <button type="button" className="cwui-btn" onClick={addInterface} disabled={!newInterface.trim()}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
              </div>
              {formError ? <div className="cwui-form-error">{formError}</div> : null}
            </div>
          ) : null}
          {dialogTab === 'general' && formError ? <div className="cwui-form-error">{formError}</div> : null}
        </CwDialog>
      ) : null}
    </div>
  )
}
