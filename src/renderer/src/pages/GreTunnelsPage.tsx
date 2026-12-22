import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Cable,
  Copy,
  Pencil,
  Plus,
  Power,
  PowerOff,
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
import {
  collectGpInterfaceNames,
  collectTunnelNames,
  gpChild,
  gpReadBool,
  gpReadText,
  gpRemoveChildren,
  gpSetBool,
  gpSetText
} from './gpShared'
import './GreTunnelsPage.css'

const DEVICE_NAME = 'localhost.localdomain'

export interface GreEditor {
  isNew: boolean
  originalName: string
  name: string
  tunnelInterface: string
  localInterface: string
  localAddress: string
  peerIp: string
  ttl: string
  copyTos: boolean
  erspan: boolean
  keepAlive: boolean
  keepAliveInterval: string
  keepAliveRetry: string
  keepAliveHold: string
  entry: XmlElement | null
}

export function readEditor(entry: XmlElement): Omit<GreEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  const local = gpChild(entry, 'local-address')
  const peer = gpChild(entry, 'peer-address')
  const ka = gpChild(entry, 'keep-alive')
  return {
    tunnelInterface: gpReadText(entry, 'tunnel-interface'),
    localInterface: gpReadText(local, 'interface'),
    localAddress: gpReadText(local, 'ip'),
    peerIp: gpReadText(peer, 'ip'),
    ttl: gpReadText(entry, 'ttl') || '64',
    copyTos: gpReadBool(entry, 'copy-tos'),
    erspan: gpReadBool(entry, 'erspan'),
    keepAlive: ka ? gpReadBool(ka, 'enable') : false,
    keepAliveInterval: gpReadText(ka, 'interval') || '10',
    keepAliveRetry: gpReadText(ka, 'retry') || '3',
    keepAliveHold: gpReadText(ka, 'hold-timer') || '5'
  }
}

export function defaultEditor(): Omit<GreEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  return {
    tunnelInterface: '',
    localInterface: '',
    localAddress: '',
    peerIp: '',
    ttl: '64',
    copyTos: false,
    erspan: false,
    keepAlive: false,
    keepAliveInterval: '10',
    keepAliveRetry: '3',
    keepAliveHold: '5'
  }
}

export function applyEditor(editor: GreEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  gpSetText(entry, 'tunnel-interface', editor.tunnelInterface)
  const existingLocal = editor.entry ? gpChild(editor.entry, 'local-address') : null
  const local = existingLocal ? cloneElement(existingLocal) : emptyElement('local-address')
  gpSetText(local, 'interface', editor.localInterface)
  gpRemoveChildren(local, 'ip')
  if (editor.localAddress.trim()) gpSetText(local, 'ip', editor.localAddress.trim())
  gpRemoveChildren(entry, 'local-address')
  entry.children.push(local)
  gpRemoveChildren(entry, 'peer-address')
  const peer = emptyElement('peer-address')
  gpSetText(peer, 'ip', editor.peerIp.trim())
  entry.children.push(peer)
  gpSetText(entry, 'ttl', editor.ttl.trim())
  gpSetBool(entry, 'copy-tos', editor.copyTos)
  gpSetBool(entry, 'erspan', editor.erspan)
  gpRemoveChildren(entry, 'keep-alive')
  if (editor.keepAlive) {
    const ka = emptyElement('keep-alive')
    gpSetBool(ka, 'enable', true)
    gpSetText(ka, 'interval', editor.keepAliveInterval.trim())
    gpSetText(ka, 'retry', editor.keepAliveRetry.trim())
    gpSetText(ka, 'hold-timer', editor.keepAliveHold.trim())
    entry.children.push(ka)
  }
  return entry
}

export function validIp(value: string): boolean {
  const parts = value.split('.')
  return (parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)) || (/^[0-9a-fA-F:]+$/.test(value) && value.includes(':'))
}

export function GreTunnelsPage(): JSX.Element {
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
        const ifaceSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }
        ]
        const tunnelSteps: PathStep[] = [
          { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }, { key: 'tunnel' }, { key: 'units' }
        ]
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

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const data = readEditor(entry)
      return [entry.attributes.name ?? '', data.tunnelInterface, data.localInterface, data.peerIp].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const interfaceOptions = useMemo(() => {
    const values = new Set(interfaces)
    if (editor?.localInterface) values.add(editor.localInterface)
    return [...values]
  }, [editor, interfaces])
  const tunnelOptions = useMemo(() => {
    const values = new Set(tunnels)
    if (editor?.tunnelInterface) values.add(editor.tunnelInterface)
    return [...values]
  }, [editor, tunnels])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultEditor(), entry: null })
    setDirty(false)
    setFormError('')
  }
  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, ...readEditor(entry), entry: cloneElement(entry) })
    setDirty(false)
    setFormError('')
  }
  const copyEntry = (entry: XmlElement): void => {
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 31)
    setEditor({ isNew: true, originalName: '', name, ...readEditor(entry), entry: null })
    setDirty(false)
    setFormError('')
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
    if (!editor.tunnelInterface) {
      setFormError(isEnglish ? 'Select a tunnel interface.' : '请选择隧道接口。')
      return
    }
    if (tunnels.length > 0 && !tunnels.includes(editor.tunnelInterface)) {
      setFormError(isEnglish ? 'Select a tunnel interface that exists on this device.' : '请选择设备上已存在的隧道接口。')
      return
    }
    if (!editor.localInterface) {
      setFormError(isEnglish ? 'Select the local interface.' : '请选择本地接口。')
      return
    }
    if (interfaces.length > 0 && !interfaces.includes(editor.localInterface)) {
      setFormError(isEnglish ? 'Select a local interface that exists on this device.' : '请选择设备上已存在的本地接口。')
      return
    }
    if (!validIp(editor.peerIp.trim())) {
      setFormError(isEnglish ? 'Enter a valid IPv4 or IPv6 peer IP address.' : '请输入有效的 IPv4 或 IPv6 对端地址。')
      return
    }
    if (!/^\d+$/.test(editor.ttl.trim()) || Number(editor.ttl) < 1 || Number(editor.ttl) > 255) {
      setFormError(isEnglish ? 'TTL must be an integer between 1 and 255.' : 'TTL 必须是 1–255 的整数。')
      return
    }
    if (editor.keepAlive) {
      if (!/^\d+$/.test(editor.keepAliveInterval.trim()) || Number(editor.keepAliveInterval) < 1 || Number(editor.keepAliveInterval) > 50) {
        setFormError(isEnglish ? 'Keep-alive interval must be an integer between 1 and 50.' : 'Keep-Alive 间隔必须是 1–50 的整数。')
        return
      }
      if (!/^\d+$/.test(editor.keepAliveRetry.trim()) || Number(editor.keepAliveRetry) < 1 || Number(editor.keepAliveRetry) > 64) {
        setFormError(isEnglish ? 'Keep-alive retry must be an integer between 1 and 64.' : 'Keep-Alive 重试次数必须是 1–64 的整数。')
        return
      }
      if (!/^\d+$/.test(editor.keepAliveHold.trim()) || Number(editor.keepAliveHold) < 1 || Number(editor.keepAliveHold) > 64) {
        setFormError(isEnglish ? 'Keep-alive hold timer must be an integer between 1 and 64.' : 'Keep-Alive 保持定时器必须是 1–64 的整数。')
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `GRE tunnel “${name}” created (not yet committed).` : `已创建 GRE 隧道“${name}”（尚未提交）。`
          : isEnglish ? `GRE tunnel “${name}” saved (not yet committed).` : `已保存 GRE 隧道“${name}”（尚未提交）。`,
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

  const toggleDisabled = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const nextDisabled = !gpReadBool(entry, 'disabled')
    const updated = cloneElement(entry)
    gpSetBool(updated, 'disabled', nextDisabled)
    try {
      await unwrap(window.pa.executeRawApi({ action: 'edit', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`, element: serializeElement(updated) }))
      notify(
        nextDisabled
          ? isEnglish ? `GRE tunnel “${name}” disabled (not yet committed).` : `已禁用 GRE 隧道“${name}”（尚未提交）。`
          : isEnglish ? `GRE tunnel “${name}” enabled (not yet committed).` : `已启用 GRE 隧道“${name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Failed to toggle GRE tunnel state: ' : '切换 GRE 隧道状态失败：'}${messageOf(toggleError)}`, 'error')
    }
  }

  const removeEntry = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete GRE Tunnel' : '删除 GRE 隧道',
      message: isEnglish ? `Delete GRE tunnel “${name}”?` : `确定删除 GRE 隧道“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Routes or policies using the tunnel interface may be affected.']
        : ['删除会写入候选配置，提交后生效。', '使用该隧道接口的路由或策略可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete Tunnel' : '删除隧道',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `GRE tunnel “${name}” deleted (not yet committed).` : `已删除 GRE 隧道“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  return (
    <div className="page gre-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > GRE Tunnels' : '网络 > GRE 隧道'}
        title={isEnglish ? 'GRE Tunnels' : 'GRE 隧道'}
        description={isEnglish ? 'Configure GRE tunnels with tunnel/local interfaces, peer address, TTL, TOS copy, ERSPAN and keep-alive options.' : '配置 GRE 隧道：隧道/本地接口、对端地址、TTL、TOS 复制、ERSPAN 与 Keep-Alive。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />
      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：GRE 隧道编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load GRE tunnels: ' : 'GRE 隧道读取失败：'}{error}
          <button type="button" className="text-link gre-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}
      <section className="panel gre-panel">
        <div className="panel-toolbar gre-toolbar">
          <SearchInput value={query} onChange={setQuery} placeholder={isEnglish ? 'Search GRE tunnels, interfaces or peer IPs...' : '搜索 GRE 隧道、接口或对端 IP...'} />
          <div className="toolbar-meta gre-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} tunnel(s)` : `共 ${filteredEntries.length} 条隧道`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add GRE Tunnel' : '新建 GRE 隧道'}
            </Button>
          </div>
        </div>
        {loading ? (
          <SkeletonRows rows={4} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Cable size={26} />}
            title={query ? (isEnglish ? 'No matching GRE tunnels' : '没有匹配的 GRE 隧道') : (isEnglish ? 'No GRE tunnels yet' : '还没有 GRE 隧道')}
            description={query ? (isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。') : (isEnglish ? 'Create a GRE tunnel by selecting tunnel/local interfaces and entering the peer IP.' : '新建 GRE 隧道时选择隧道接口与本地接口，并填写对端 IP。')}
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>{isEnglish ? 'Add GRE Tunnel' : '新建 GRE 隧道'}</Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table gre-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Tunnel Name' : '隧道名称'}</th>
                  <th>{isEnglish ? 'Tunnel Interface' : '隧道接口'}</th>
                  <th>{isEnglish ? 'Local Interface' : '本地接口'}</th>
                  <th>{isEnglish ? 'Peer IP' : '对端 IP'}</th>
                  <th>{isEnglish ? 'Options' : '选项'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const data = readEditor(entry)
                  const disabled = gpReadBool(entry, 'disabled')
                  return (
                    <tr key={name} className={disabled ? 'row-disabled' : ''}>
                      <td>
                        <div className="gre-name">
                          <span className="gre-icon"><Cable size={15} /></span>
                          <div>
                            <strong>{name}</strong>
                            {disabled ? <Badge tone="neutral">{isEnglish ? 'Disabled' : '已禁用'}</Badge> : null}
                          </div>
                        </div>
                      </td>
                      <td><code className="gre-code">{data.tunnelInterface || '—'}</code></td>
                      <td><code className="gre-code">{data.localInterface || '—'}</code></td>
                      <td><span className="gre-peer">{data.peerIp || '—'}</span></td>
                      <td>
                        <div className="gre-chips">
                          {data.copyTos ? <Badge tone="blue">Copy TOS</Badge> : null}
                          {data.erspan ? <Badge tone="violet">ERSPAN</Badge> : null}
                          {data.keepAlive ? <Badge tone="green">{isEnglish ? `Keep-Alive ${data.keepAliveInterval}` : `Keep-Alive ${data.keepAliveInterval}`}</Badge> : null}
                          {!data.copyTos && !data.erspan && !data.keepAlive ? <span className="muted">{isEnglish ? 'TTL only' : '仅 TTL'}</span> : null}
                        </div>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyEntry(entry)} disabled={offline || loading}><Copy size={15} /></IconButton>
                          <IconButton
                            label={disabled ? (isEnglish ? `Enable ${name}` : `启用 ${name}`) : (isEnglish ? `Disable ${name}` : `禁用 ${name}`)}
                            onClick={() => void toggleDisabled(entry)}
                            disabled={offline || loading}
                          >
                            {disabled ? <Power size={15} /> : <PowerOff size={15} />}
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}><Pencil size={15} /></IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeEntry(entry)} disabled={offline || loading}><Trash2 size={15} /></IconButton>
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
        title={editor ? (editor.isNew ? (isEnglish ? 'Add GRE Tunnel' : '新建 GRE 隧道') : (isEnglish ? `Edit “${editor.name}”` : `编辑 GRE 隧道“${editor.name}”`)) : ''}
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={800}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="gre-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>{isEnglish ? 'Cancel' : '取消'}</Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>{isEnglish ? 'Save GRE Tunnel' : '保存 GRE 隧道'}</Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="gre-editor">
            <section className="gre-section">
              <div className="gre-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <div className="gre-basic-grid">
                <Field label={isEnglish ? 'Tunnel Name' : '隧道名称'} required hint={isEnglish ? 'Start with a letter; 1–31 letters, numbers, ".", "_" and "-".' : '以字母开头，1–31 个字符，仅支持字母、数字、点、下划线和短横线。'}>
                  <TextInput value={editor.name} autoFocus={editor.isNew} disabled={!editor.isNew} spellCheck={false} autoComplete="off" maxLength={31} placeholder={isEnglish ? 'for example GRE-HQ' : '例如 GRE-HQ'} aria-label="gre-name" onChange={(event) => updateEditor({ name: event.target.value })} />
                </Field>
              </div>
            </section>
            <section className="gre-section">
              <div className="gre-section-head">
                <div>
                  <h3>{isEnglish ? 'Interfaces & Peer' : '接口与对端'}</h3>
                  <p>{isEnglish ? 'Select existing tunnel and local interfaces and enter the remote peer IP address.' : '选择已有隧道接口与本地接口，并填写对端 IP 地址。'}</p>
                </div>
              </div>
              <div className="gre-address-grid">
                <Field label={isEnglish ? 'Tunnel Interface' : '隧道接口'} required>
                  <SelectInput value={editor.tunnelInterface} aria-label={isEnglish ? 'Tunnel interface' : '隧道接口'} onChange={(event) => updateEditor({ tunnelInterface: event.target.value })}>
                    <option value="">{isEnglish ? 'Select a tunnel interface...' : '请选择隧道接口...'}</option>
                    {tunnelOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Local Interface' : '本地接口'} required>
                  <SelectInput value={editor.localInterface} aria-label={isEnglish ? 'Local interface' : '本地接口'} onChange={(event) => updateEditor({ localInterface: event.target.value })}>
                    <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
                    {interfaceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Peer IP Address' : '对端 IP 地址'} required hint={isEnglish ? 'IPv4 or IPv6 address of the GRE peer.' : 'GRE 对端的 IPv4 或 IPv6 地址。'}>
                  <TextInput value={editor.peerIp} spellCheck={false} autoComplete="off" placeholder="203.0.113.20" aria-label={isEnglish ? 'Peer IP' : '对端 IP'} onChange={(event) => updateEditor({ peerIp: event.target.value })} />
                </Field>
              </div>
              {tunnels.length === 0 ? <Notice tone="warning">{isEnglish ? 'No tunnel interfaces were found; create one under Network > Interfaces > Tunnel first.' : '尚未找到隧道接口；请先到 网络 > 接口 > Tunnel 创建隧道接口。'}</Notice> : null}
              {interfaces.length === 0 ? <Notice tone="warning">{isEnglish ? 'No interfaces were found; create an interface first.' : '尚未找到可用接口；请先创建接口。'}</Notice> : null}
            </section>
            <section className="gre-section">
              <div className="gre-section-head"><h3>{isEnglish ? 'Options & Keep-Alive' : '选项与 Keep-Alive'}</h3></div>
              <div className="gre-options-grid">
                <Field label={isEnglish ? 'TTL' : 'TTL'} hint={isEnglish ? '1–255; default 64.' : '1–255，默认 64。'}>
                  <TextInput value={editor.ttl} inputMode="numeric" aria-label="ttl" onChange={(event) => updateEditor({ ttl: event.target.value.replace(/[^\d]/g, '') })} />
                </Field>
                <div className="gre-checks">
                  <Checkbox checked={editor.copyTos} label={isEnglish ? 'Copy TOS Bits' : '复制 TOS 位'} onChange={(event) => updateEditor({ copyTos: event.target.checked })} />
                  <Checkbox checked={editor.erspan} label={isEnglish ? 'ERSPAN (Tap Mode)' : 'ERSPAN（Tap 模式）'} onChange={(event) => updateEditor({ erspan: event.target.checked })} />
                </div>
              </div>
              <Checkbox checked={editor.keepAlive} label={isEnglish ? 'Enable Keep-Alive Monitoring' : '启用 Keep-Alive 监控'} onChange={(event) => updateEditor({ keepAlive: event.target.checked })} />
              {editor.keepAlive ? (
                <div className="gre-ka-grid">
                  <Field label={isEnglish ? 'Interval' : '间隔'} hint={isEnglish ? '1–50; default 10.' : '1–50，默认 10。'}>
                    <TextInput value={editor.keepAliveInterval} inputMode="numeric" aria-label="keepalive-interval" onChange={(event) => updateEditor({ keepAliveInterval: event.target.value.replace(/[^\d]/g, '') })} />
                  </Field>
                  <Field label={isEnglish ? 'Retry' : '重试次数'} hint={isEnglish ? '1–64; default 3.' : '1–64，默认 3。'}>
                    <TextInput value={editor.keepAliveRetry} inputMode="numeric" aria-label="keepalive-retry" onChange={(event) => updateEditor({ keepAliveRetry: event.target.value.replace(/[^\d]/g, '') })} />
                  </Field>
                  <Field label={isEnglish ? 'Hold Timer' : '保持定时器'} hint={isEnglish ? '1–64; default 5.' : '1–64，默认 5。'}>
                    <TextInput value={editor.keepAliveHold} inputMode="numeric" aria-label="keepalive-hold" onChange={(event) => updateEditor({ keepAliveHold: event.target.value.replace(/[^\d]/g, '') })} />
                  </Field>
                </div>
              ) : null}
            </section>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="gre-note">{isEnglish ? 'Enable/disable this tunnel from the list power action; local-address choice fields and other unknown fields are preserved when editing.' : '隧道启用/禁用请在列表行内电源按钮操作；编辑时会保留本地地址 choice 等未展示字段。'}</div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
