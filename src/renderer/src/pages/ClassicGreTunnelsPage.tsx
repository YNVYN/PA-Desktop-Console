import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Ban,
  CircleMinus,
  CirclePlus,
  FileDown,
  Power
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
  applyEditor,
  defaultEditor,
  readEditor,
  validIp,
  type GreEditor
} from './GreTunnelsPage'
import {
  collectGpInterfaceNames,
  collectTunnelNames,
  gpReadBool,
  gpSetBool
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
type GreData = Omit<GreEditor, 'isNew' | 'originalName' | 'name' | 'entry'>

function setBoolXml(entry: XmlElement, tag: string, value: boolean): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = 'yes'
  entry.children.push(node)
}

export function ClassicGreTunnelsPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'tunnel' },
      { key: 'gre' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/tunnel/gre`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<string[]>([])
  const [tunnels, setTunnels] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<GreEditor | null>(null)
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
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']`
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const [result, ifaceResult, tunnelResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/interface` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/network/interface/tunnel/units` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const ifaceSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }]
        const tunnelSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }, { key: 'tunnel' }, { key: 'units' }]
        setInterfaces(collectGpInterfaceNames(parseConfigResponse(ifaceResult.raw, ifaceSteps)))
        setTunnels(collectTunnelNames(parseConfigResponse(tunnelResult.raw, tunnelSteps)))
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
      return { entry, name, data: readEditor(entry), disabled: gpReadBool(entry, 'disabled') }
    }).filter(({ name, data }) => {
      if (!needle) return true
      return [name, data.localInterface, data.localAddress, data.peerIp, data.tunnelInterface].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const selectedEntries = useMemo(() => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')), [entries, selectedKeys])
  const hasSelection = selectedEntries.length > 0
  const allSelectedDisabled = hasSelection && selectedEntries.every((entry) => gpReadBool(entry, 'disabled'))
  const allSelectedEnabled = hasSelection && selectedEntries.every((entry) => !gpReadBool(entry, 'disabled'))

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultEditor(), entry: null })
    setFormError('')
    setDirty(false)
  }
  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, ...readEditor(entry), entry: cloneElement(entry) })
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<GreEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this GRE tunnel will be lost on close.' : '当前 GRE 隧道的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const requiredMissing = (candidate: GreEditor): boolean => !candidate.name.trim() || !candidate.localInterface || !candidate.peerIp.trim() || !candidate.tunnelInterface

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a GRE tunnel name.' : '请输入 GRE 隧道名称。')
      return
    }
    if (!/^[A-Za-z][A-Za-z0-9._-]*$/.test(name) || name.length > 31) {
      setFormError(isEnglish ? 'Tunnel name must start with a letter and contain 1–31 letters, numbers, dots, underscores or hyphens.' : '隧道名称需以字母开头，1–31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A GRE tunnel with this name already exists.' : '已存在同名 GRE 隧道。')
      return
    }
    if (!editor.tunnelInterface || (tunnels.length > 0 && !tunnels.includes(editor.tunnelInterface))) {
      setFormError(isEnglish ? 'Select a tunnel interface that exists on this device.' : '请选择设备上已存在的隧道接口。')
      return
    }
    if (!editor.localInterface || (interfaces.length > 0 && !interfaces.includes(editor.localInterface))) {
      setFormError(isEnglish ? 'Select a local interface that exists on this device.' : '请选择设备上已存在的本地接口。')
      return
    }
    if (!validIp(editor.peerIp.trim())) {
      setFormError(isEnglish ? 'Enter a valid IPv4 or IPv6 peer IP address.' : '请输入有效的 IPv4 或 IPv6 对端地址。')
      return
    }
    if (editor.localAddress.trim() && !validIp(editor.localAddress.trim())) {
      setFormError(isEnglish ? 'Enter a valid local IP address.' : '请输入有效的本地 IP 地址。')
      return
    }
    if (!/^\d+$/.test(editor.ttl.trim()) || Number(editor.ttl) < 1 || Number(editor.ttl) > 255) {
      setFormError(isEnglish ? 'TTL must be an integer between 1 and 255.' : 'TTL 必须是 1–255 的整数。')
      return
    }
    if (editor.keepAlive) {
      if (!/^\d+$/.test(editor.keepAliveInterval.trim()) || Number(editor.keepAliveInterval) < 1 || Number(editor.keepAliveInterval) > 50) {
        setFormError(isEnglish ? 'Keep Alive Interval must be an integer between 1 and 50 seconds.' : 'Keep Alive 间隔必须是 1–50 秒的整数。')
        return
      }
      if (!/^\d+$/.test(editor.keepAliveRetry.trim()) || Number(editor.keepAliveRetry) < 1 || Number(editor.keepAliveRetry) > 64) {
        setFormError(isEnglish ? 'Keep Alive Retry must be an integer between 1 and 64.' : 'Keep Alive 重试次数必须是 1–64 的整数。')
        return
      }
      if (!/^\d+$/.test(editor.keepAliveHold.trim()) || Number(editor.keepAliveHold) < 1 || Number(editor.keepAliveHold) > 64) {
        setFormError(isEnglish ? 'Keep Alive Hold Timer must be an integer between 1 and 64.' : 'Keep Alive Hold Timer 必须是 1–64 的整数。')
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `GRE tunnel “${name}” created (not yet committed).` : `已创建 GRE 隧道“${name}”（尚未提交）。`
        : isEnglish ? `GRE tunnel “${name}” saved (not yet committed).` : `已保存 GRE 隧道“${name}”（尚未提交）。`, 'success')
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

  const toggleSelected = async (disabled: boolean): Promise<void> => {
    if (offline || !hasSelection) return
    for (const entry of selectedEntries) {
      const name = entry.attributes.name ?? ''
      const updated = cloneElement(entry)
      setBoolXml(updated, 'disabled', disabled)
      await unwrap(window.pa.executeRawApi({ action: 'edit', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`, element: serializeElement(updated) }))
    }
    notify(disabled
      ? isEnglish ? `${selectedEntries.length} GRE tunnel(s) disabled (not yet committed).` : `已禁用 ${selectedEntries.length} 条 GRE 隧道（尚未提交）。`
      : isEnglish ? `${selectedEntries.length} GRE tunnel(s) enabled (not yet committed).` : `已启用 ${selectedEntries.length} 条 GRE 隧道（尚未提交）。`, 'success')
    setSelectedKeys([])
    reload()
  }
  const enableSelected = async (): Promise<void> => {
    try { await toggleSelected(false) } catch (toggleError) {
      notify(`${isEnglish ? 'Failed to enable GRE tunnels: ' : '启用 GRE 隧道失败：'}${messageOf(toggleError)}`, 'error')
    }
  }
  const disableSelected = async (): Promise<void> => {
    try { await toggleSelected(true) } catch (toggleError) {
      notify(`${isEnglish ? 'Failed to disable GRE tunnels: ' : '禁用 GRE 隧道失败：'}${messageOf(toggleError)}`, 'error')
    }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || !hasSelection) return
    const ok = await confirm({
      title: isEnglish ? 'Delete GRE Tunnel' : '删除 GRE 隧道',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete GRE tunnel “${selectedEntries[0].attributes.name ?? ''}”?` : `确定删除 GRE 隧道“${selectedEntries[0].attributes.name ?? ''}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected GRE tunnels?` : `确定删除选中的 ${selectedEntries.length} 条 GRE 隧道吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} GRE tunnel(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 条 GRE 隧道（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Source Interface', 'Local IP', 'Peer IP', 'Tunnel Interface', 'Virtual Router', 'Virtual System', 'Security Zone']
    const lines = rows.map(({ name, data }) => [name, data.localInterface, data.localAddress, data.peerIp, data.tunnelInterface, '', 'vsys1', ''].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'gre-tunnels.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const groups = [
    { columns: [
      { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 154, render: ({ entry, name, disabled }: (typeof rows)[number]) => <button type="button" className={`cwui-link ${disabled ? 'is-disabled' : ''}`} title={name} onClick={(event) => { event.stopPropagation(); openEdit(entry) }}>{name}</button> },
      { key: 'sourceInterface', label: isEnglish ? 'SOURCE INTERFACE' : '源接口', width: 154, render: ({ data }: (typeof rows)[number]) => data.localInterface || '—' },
      { key: 'localIp', label: isEnglish ? 'LOCAL IP' : '本地 IP', width: 154, render: ({ data }: (typeof rows)[number]) => data.localAddress || '—' },
      { key: 'peerIp', label: isEnglish ? 'PEER IP' : '对端 IP', width: 154, render: ({ data }: (typeof rows)[number]) => data.peerIp || '—' },
      { key: 'tunnelInterface', label: isEnglish ? 'TUNNEL INTERFACE' : '隧道接口', width: 154, render: ({ data }: (typeof rows)[number]) => data.tunnelInterface || '—' },
      { key: 'virtualRouter', label: isEnglish ? 'VIRTUAL ROUTER' : '虚拟路由器', width: 154, render: () => '—' },
      { key: 'virtualSystem', label: isEnglish ? 'VIRTUAL SYSTEM' : '虚拟系统', width: 154, render: () => 'vsys1' },
      { key: 'securityZone', label: isEnglish ? 'SECURITY ZONE' : '安全域', width: 154, render: () => '—' }
    ] }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'enable', label: isEnglish ? 'Enable' : '启用', icon: <Power size={14} />, onClick: () => void enableSelected(), disabled: offline || !hasSelection || allSelectedEnabled },
    { key: 'disable', label: isEnglish ? 'Disable' : '禁用', icon: <Ban size={14} />, onClick: () => void disableSelected(), disabled: offline || !hasSelection || allSelectedDisabled },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  const interfaceOptions = useMemo(() => [...new Set([editor?.localInterface, ...interfaces].filter((value): value is string => Boolean(value)))], [editor?.localInterface, interfaces])
  const tunnelOptions = useMemo(() => [...new Set([editor?.tunnelInterface, ...tunnels].filter((value): value is string => Boolean(value)))], [editor?.tunnelInterface, tunnels])

  return (
    <div className="cwui-page cwui-gre-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：GRE 隧道编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load GRE tunnels: ' : 'GRE 隧道读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid groups={groups} rows={rows} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'GRE Tunnel' : 'GRE 隧道'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={saving || requiredMissing(editor)}
          width={800}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-gre-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Interface' : '接口'}>
              <select id="cw-gre-local" className={`cwui-select ${!editor.localInterface ? 'is-invalid' : ''}`} value={editor.localInterface} onChange={(event) => updateEditor({ localInterface: event.target.value })}>
                <option value="" />
                {interfaceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Local Address' : '本地地址'}>
              <input id="cw-gre-local-address" className="cwui-input" value={editor.localAddress} spellCheck={false} placeholder={isEnglish ? 'IP address (optional)' : 'IP 地址（可选）'} onChange={(event) => updateEditor({ localAddress: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Peer Address' : '对端地址'}>
              <input id="cw-gre-peer" className={`cwui-input ${!editor.peerIp.trim() ? 'is-invalid' : ''}`} value={editor.peerIp} spellCheck={false} placeholder="203.0.113.20" onChange={(event) => updateEditor({ peerIp: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Tunnel Interface' : '隧道接口'}>
              <select id="cw-gre-tunnel" className={`cwui-select ${!editor.tunnelInterface ? 'is-invalid' : ''}`} value={editor.tunnelInterface} onChange={(event) => updateEditor({ tunnelInterface: event.target.value })}>
                <option value="" />
                {tunnelOptions.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label="TTL">
              <input id="cw-gre-ttl" className="cwui-input" value={editor.ttl} inputMode="numeric" onChange={(event) => updateEditor({ ttl: event.target.value.replace(/[^\d]/g, '') })} />
            </CwFormRow>
            <CwFormRow label="">
              <label className="cwui-check"><input type="checkbox" checked={editor.copyTos} onChange={(event) => updateEditor({ copyTos: event.target.checked })} /><span>{isEnglish ? 'Copy ToS Header' : '复制 ToS 头'}</span></label>
            </CwFormRow>
            <CwFormRow label="">
              <label className="cwui-check"><input type="checkbox" checked={editor.erspan} onChange={(event) => updateEditor({ erspan: event.target.checked })} /><span>ERSPAN</span></label>
            </CwFormRow>
            <fieldset className="cwui-fieldset">
              <legend>
                <label className="cwui-check"><input type="checkbox" checked={editor.keepAlive} onChange={(event) => updateEditor({ keepAlive: event.target.checked })} /><span>{isEnglish ? 'Keep Alive' : 'Keep Alive'}</span></label>
              </legend>
              <CwFormRow label={isEnglish ? 'Interval (sec)' : '间隔（秒）'}>
                <input className="cwui-input" value={editor.keepAliveInterval} disabled={!editor.keepAlive} inputMode="numeric" onChange={(event) => updateEditor({ keepAliveInterval: event.target.value.replace(/[^\d]/g, '') })} />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Retry' : '重试'}>
                <input className="cwui-input" value={editor.keepAliveRetry} disabled={!editor.keepAlive} inputMode="numeric" onChange={(event) => updateEditor({ keepAliveRetry: event.target.value.replace(/[^\d]/g, '') })} />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Hold Timer' : '保持定时器'}>
                <input className="cwui-input" value={editor.keepAliveHold} disabled={!editor.keepAlive} inputMode="numeric" onChange={(event) => updateEditor({ keepAliveHold: event.target.value.replace(/[^\d]/g, '') })} />
              </CwFormRow>
            </fieldset>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
