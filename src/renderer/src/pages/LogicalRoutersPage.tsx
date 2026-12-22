import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  GitBranch,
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
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Modal,
  Notice,
  PageHeader,
  SearchInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import { MultiSelect } from '../components/MultiSelect'
import { collectGpInterfaceNames, collectTunnelNames, gpChild } from './gpShared'
import './LogicalRoutersPage.css'

const DEVICE_NAME = 'localhost.localdomain'

export interface LrEditor {
  isNew: boolean
  originalName: string
  name: string
  interfaces: string[]
  entry: XmlElement | null
}

function gpRemoveChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function setText(parent: XmlElement, tag: string, value: string): void {
  gpRemoveChildren(parent, tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return gpChild(parent, tag)?.text?.trim() ?? ''
}

function readMembers(parent: XmlElement | null | undefined, tag: string): string[] {
  const node = parent ? gpChild(parent, tag) : null
  return (node?.children ?? [])
    .filter((child) => child.tag === 'member' && child.text?.trim())
    .map((child) => child.text!.trim())
}

export function readVrf(entry: XmlElement): { vrfName: string; interfaces: string[] } {
  const vrf = gpChild(gpChild(entry, 'vrf'), 'entry')
  return { vrfName: vrf?.attributes.name ?? '', interfaces: readMembers(vrf, 'interface') }
}

export function buildEntry(editor: LrEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  const existingVrf = editor.isNew ? null : gpChild(gpChild(editor.entry, 'vrf'), 'entry')
  const vrf = existingVrf ? cloneElement(existingVrf) : emptyElement('entry')
  vrf.attributes.name = 'default'
  gpRemoveChildren(vrf, 'interface')
  if (editor.interfaces.length > 0) {
    const ifaceNode = emptyElement('interface')
    for (const name of editor.interfaces) {
      const member = emptyElement('member')
      member.text = name
      ifaceNode.children.push(member)
    }
    vrf.children.push(ifaceNode)
  }
  const vrfList = emptyElement('vrf')
  vrfList.children.push(vrf)
  gpRemoveChildren(entry, 'vrf')
  entry.children.push(vrfList)
  return entry
}

export function LogicalRoutersPage(): JSX.Element {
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
  const [editor, setEditor] = useState<LrEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [addInterfaceOpen, setAddInterfaceOpen] = useState(false)
  const [newInterfaceName, setNewInterfaceName] = useState('')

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
        const [result, ifaceResult, tunnelResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface` })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface/tunnel/units` })).catch(emptyIfMissing)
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

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const data = readVrf(entry)
      return [entry.attributes.name ?? '', data.vrfName, ...data.interfaces].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', interfaces: [], entry: null })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    const data = readVrf(entry)
    setEditor({ isNew: false, originalName: name, name, interfaces: data.interfaces, entry: cloneElement(entry) })
    setDirty(false)
    setFormError('')
  }

  const copyEntry = (entry: XmlElement): void => {
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 31)
    const data = readVrf(entry)
    setEditor({ isNew: true, originalName: '', name, interfaces: data.interfaces, entry: null })
    setDirty(false)
    setFormError('')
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

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a logical router name.' : '请输入逻辑路由器名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 31) {
      setFormError(isEnglish ? 'Logical router name must be 1–31 letters, numbers, dots, underscores or hyphens.' : '逻辑路由器名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A logical router with this name already exists.' : '已存在同名逻辑路由器。')
      return
    }
    if (interfaces.length > 0) {
      const missing = editor.interfaces.find((item) => !interfaces.includes(item) && item !== 'any')
      if (missing) {
        setFormError(isEnglish ? `Interface “${missing}” was not found on this device.` : `未在设备上找到接口“${missing}”。`)
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = buildEntry(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `Logical router “${name}” created (not yet committed).` : `已创建逻辑路由器“${name}”（尚未提交）。`
          : isEnglish ? `Logical router “${name}” saved (not yet committed).` : `已保存逻辑路由器“${name}”（尚未提交）。`,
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
      title: isEnglish ? 'Delete Logical Router' : '删除逻辑路由器',
      message: isEnglish ? `Delete logical router “${name}”?` : `确定删除逻辑路由器“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Interfaces or routing protocols assigned to this logical router will no longer use its VRF.']
        : ['删除会写入候选配置，提交后生效。', '分配到该逻辑路由器的接口或路由协议将不再使用此 VRF。'],
      confirmLabel: isEnglish ? 'Delete Logical Router' : '删除逻辑路由器',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `Logical router “${name}” deleted (not yet committed).` : `已删除逻辑路由器“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const optionalInterfaceOptions = useMemo(() => [...new Set([...interfaces, ...(editor?.interfaces ?? [])])], [editor, interfaces])

  return (
    <div className="page lr-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > Routing > Logical Routers' : '网络 > 路由 > 逻辑路由器'}
        title={isEnglish ? 'Logical Routers' : '逻辑路由器'}
        description={isEnglish ? 'Configure logical routers with the predefined default VRF and member interfaces; advanced routing protocols, ECMP, RIB filters and multicast settings are preserved.' : '配置逻辑路由器：预定义 default VRF 与成员接口；路由协议、ECMP、RIB 过滤器与组播等高级设置在编辑时保留。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />
      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：逻辑路由器编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load logical routers: ' : '逻辑路由器读取失败：'}{error}
          <button type="button" className="text-link lr-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel lr-panel">
        <div className="panel-toolbar lr-toolbar">
          <SearchInput value={query} onChange={setQuery} placeholder={isEnglish ? 'Search logical routers, VRFs or interfaces...' : '搜索逻辑路由器、VRF 或接口...'} />
          <div className="toolbar-meta lr-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} logical router(s)` : `共 ${filteredEntries.length} 个逻辑路由器`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add Logical Router' : '新建逻辑路由器'}
            </Button>
          </div>
        </div>
        {loading ? (
          <SkeletonRows rows={4} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<GitBranch size={26} />}
            title={query ? (isEnglish ? 'No matching logical routers' : '没有匹配的逻辑路由器') : (isEnglish ? 'No logical routers yet' : '还没有逻辑路由器')}
            description={query ? (isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。') : (isEnglish ? 'Create a logical router and select member interfaces for its default VRF.' : '新建逻辑路由器并为其 default VRF 选择成员接口。')}
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>{isEnglish ? 'Add Logical Router' : '新建逻辑路由器'}</Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table lr-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Logical Router' : '逻辑路由器'}</th>
                  <th>{isEnglish ? 'VRF Name' : 'VRF 名称'}</th>
                  <th>{isEnglish ? 'Member Interfaces' : '成员接口'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const data = readVrf(entry)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="lr-name">
                          <span className="lr-icon"><GitBranch size={15} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td>{data.vrfName ? <code className="lr-code">{data.vrfName}</code> : <span className="muted">—</span>}</td>
                      <td>
                        {data.interfaces.length > 0 ? (
                          <div className="lr-chips">
                            {data.interfaces.slice(0, 4).map((iface) => <Badge tone="neutral" key={iface}>{iface}</Badge>)}
                            {data.interfaces.length > 4 ? <span className="lr-more">+{data.interfaces.length - 4}</span> : null}
                          </div>
                        ) : <span className="muted">{isEnglish ? 'None' : '无'}</span>}
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyEntry(entry)} disabled={offline || loading}><Copy size={15} /></IconButton>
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
        title={editor ? (editor.isNew ? (isEnglish ? 'Add Logical Router' : '新建逻辑路由器') : (isEnglish ? `Edit “${editor.name}”` : `编辑逻辑路由器“${editor.name}”`)) : ''}
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={720}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="lr-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>{isEnglish ? 'Cancel' : '取消'}</Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>{isEnglish ? 'Save Logical Router' : '保存逻辑路由器'}</Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="lr-editor">
            <section className="lr-section">
              <div className="lr-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <div className="lr-basic-grid">
                <Field label={isEnglish ? 'Logical Router Name' : '逻辑路由器名称'} required hint={isEnglish ? '1–31 letters, numbers, ".", "_" and "-".' : '1–31 个字符，仅支持字母、数字、点、下划线和短横线。'}>
                  <TextInput value={editor.name} autoFocus={editor.isNew} disabled={!editor.isNew} spellCheck={false} autoComplete="off" maxLength={31} placeholder={isEnglish ? 'for example LR-BRANCH' : '例如 LR-BRANCH'} aria-label="logical-router-name" onChange={(event) => updateEditor({ name: event.target.value })} />
                </Field>
                <Field label={isEnglish ? 'VRF' : 'VRF'} hint={isEnglish ? 'PAN-OS logical routers use the predefined "default" VRF; member interfaces below are assigned to it.' : 'PAN-OS 逻辑路由器使用预定义的 default VRF；下方成员接口会加入此 VRF。'}>
                  <TextInput value="default" disabled aria-label="vrf-name" />
                </Field>
              </div>
            </section>
            <section className="lr-section">
              <div className="lr-section-head">
                <div>
                  <h3>{isEnglish ? 'Member Interfaces' : '成员接口'}</h3>
                  <p>{isEnglish ? 'Select one or more existing network interfaces assigned to this VRF.' : '选择一个或多个已有网络接口加入此 VRF。'}</p>
                </div>
              </div>
              <Field label={isEnglish ? 'Interfaces' : '接口'} hint={isEnglish ? 'Options come from existing Ethernet/aggregate/loopback/VLAN/tunnel interfaces.' : '候选项来自已有 Ethernet/聚合/环回/VLAN/Tunnel 接口。'}>
                <MultiSelect
                  value={editor.interfaces}
                  onChange={(value) => updateEditor({ interfaces: value })}
                  options={optionalInterfaceOptions}
                  placeholder={isEnglish ? 'Select interfaces...' : '选择接口...'}
                  emptyText={isEnglish ? 'No interfaces available' : '没有可用接口'}
                />
              </Field>
              <div className="lr-interface-actions">
                <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={() => setAddInterfaceOpen(true)} disabled={offline}>
                  {isEnglish ? 'Create Interface' : '新建接口'}
                </Button>
                {interfaces.length === 0 ? <Notice tone="warning">{isEnglish ? 'No existing interfaces were found; create one under Network > Interfaces (or via the button above).' : '尚未找到已有接口；请先到 网络 > 接口 创建，或使用上方按钮新建。'}</Notice> : null}
              </div>
            </section>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="lr-note">{isEnglish ? 'BGP/OSPF/RIP/multicast routing, ECMP, admin distances, RIB filters and other advanced VRF fields are preserved when editing.' : '编辑已有逻辑路由器时，VRF 内的 BGP/OSPF/RIP/组播路由、ECMP、管理距离与 RIB 过滤器等高级字段会原样保留。'}</div>
          </div>
        ) : null}
      </Drawer>

      <Modal
        open={addInterfaceOpen}
        title={isEnglish ? 'Create Interface' : '新建接口'}
        onClose={() => {
          if (saving) return
          setAddInterfaceOpen(false)
          setNewInterfaceName('')
          setFormError('')
        }}
        footer={
          <div className="lr-editor-footer">
            <Button variant="secondary" onClick={() => { setAddInterfaceOpen(false); setNewInterfaceName('') }}>{isEnglish ? 'Cancel' : '取消'}</Button>
            <Button
              variant="primary"
              icon={<Plus size={15} />}
              onClick={() => {
                const name = newInterfaceName.trim()
                if (!name) {
                  setFormError(isEnglish ? 'Enter an interface name.' : '请输入接口名称。')
                  return
                }
                if (!/^[A-Za-z][A-Za-z0-9._/-]*$/.test(name)) {
                  setFormError(isEnglish ? 'Interface name may contain letters, numbers, ".", "_", "/" and "-".' : '接口名称仅支持字母、数字、点、下划线、斜线和短横线。')
                  return
                }
                if (interfaces.includes(name)) {
                  setFormError(isEnglish ? `Interface “${name}” already exists.` : `接口“${name}”已存在。`)
                  return
                }
                setInterfaces((current) => [...current, name].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
                if (editor) updateEditor({ interfaces: [...new Set([...editor.interfaces, name])] })
                setAddInterfaceOpen(false)
                setNewInterfaceName('')
                setFormError('')
              }}
            >
              {isEnglish ? 'Add to List' : '添加到列表'}
            </Button>
          </div>
        }
      >
        <Field label={isEnglish ? 'Interface Name' : '接口名称'} required hint={isEnglish ? 'Adds the interface name to this page list so it can be selected in the MultiSelect above.' : '将接口名称加入本页候选列表，便于在上方多选框中选中。'}>
          <TextInput
            value={newInterfaceName}
            autoFocus
            spellCheck={false}
            autoComplete="off"
            placeholder={isEnglish ? 'for example ethernet1/8' : '例如 ethernet1/8'}
            aria-label="new-interface-name"
            onChange={(event) => setNewInterfaceName(event.target.value)}
          />
        </Field>
        {formError ? <Notice tone="danger">{formError}</Notice> : null}
      </Modal>
    </div>
  )
}
