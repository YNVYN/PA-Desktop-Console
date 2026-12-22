import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Globe2,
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
  MultiSelect,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './VlansPage.css'

const DEVICE_NAME = 'localhost.localdomain'

interface MacEntry {
  key: string
  mac: string
  interfaceName: string
}

interface VlanEditor {
  isNew: boolean
  originalName: string
  name: string
  interfaces: string[]
  virtualInterface: string
  macs: MacEntry[]
  entry: XmlElement | null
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

function l2InterfaceNames(node: XmlElement | null): string[] {
  if (!node) return []
  const names = new Set<string>()
  for (const container of node.children) {
    if (!['ethernet', 'aggregate-ethernet'].includes(container.tag)) continue
    for (const child of container.children) {
      if (child.tag === 'entry' && child.attributes.name && childOf(child, 'layer2')) names.add(child.attributes.name)
    }
  }
  return [...names].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
}

function vlanInterfaceNames(node: XmlElement | null): string[] {
  const units = node ? childOf(node, 'units') : null
  return (units?.children ?? [])
    .filter((child) => child.tag === 'entry' && child.attributes.name)
    .map((child) => child.attributes.name)
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
}

function readEditor(entry: XmlElement): Pick<VlanEditor, 'interfaces' | 'virtualInterface' | 'macs'> {
  const interfaceNode = childOf(entry, 'interface')
  const virtualNode = childOf(entry, 'virtual-interface')
  const macNode = childOf(entry, 'mac')
  return {
    interfaces: (interfaceNode?.children ?? [])
      .filter((child) => child.tag === 'member')
      .map((child) => child.text?.trim() ?? '')
      .filter(Boolean),
    virtualInterface: readText(virtualNode, 'interface'),
    macs: (macNode?.children ?? [])
      .filter((child) => child.tag === 'entry' && child.attributes.name)
      .map((child, index) => ({
        key: `${child.attributes.name ?? 'mac'}-${index}`,
        mac: child.attributes.name ?? '',
        interfaceName: readText(child, 'interface')
      }))
  }
}

function applyEditor(editor: VlanEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  removeChildren(entry, 'interface')
  if (editor.interfaces.length > 0) {
    const node = emptyElement('interface')
    for (const member of editor.interfaces) {
      const item = emptyElement('member')
      item.text = member
      node.children.push(item)
    }
    entry.children.push(node)
  }
  const virtual = editor.virtualInterface.trim()
  removeChildren(entry, 'virtual-interface')
  if (virtual) {
    const node = emptyElement('virtual-interface')
    setText(node, 'interface', virtual)
    entry.children.push(node)
  }
  removeChildren(entry, 'mac')
  if (editor.macs.length > 0) {
    const node = emptyElement('mac')
    for (const item of editor.macs) {
      const mac = emptyElement('entry', { name: item.mac.trim().toLowerCase() })
      setText(mac, 'interface', item.interfaceName.trim())
      node.children.push(mac)
    }
    entry.children.push(node)
  }
  return entry
}

export function VlansPage(): JSX.Element {
  const { session, offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'vlan' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/vlan`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [l2Interfaces, setL2Interfaces] = useState<string[]>([])
  const [vlanInterfaces, setVlanInterfaces] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<VlanEditor | null>(null)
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
        const ifaceSteps: PathStep[] = [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'network' },
          { key: 'interface' }
        ]
        const vlanIfaceSteps: PathStep[] = [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'network' },
          { key: 'interface' },
          { key: 'vlan' }
        ]
        const [result, ifaceResult, vlanIfaceResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(
            window.pa.executeRawApi({
              action: 'get',
              xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface`
            })
          ).catch((ifaceError) => {
            if (isMissingNodeError(ifaceError)) return { raw: '' } as { raw: string }
            throw ifaceError
          }),
          unwrap(
            window.pa.executeRawApi({
              action: 'get',
              xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface/vlan`
            })
          ).catch((vlanError) => {
            if (isMissingNodeError(vlanError)) return { raw: '' } as { raw: string }
            throw vlanError
          })
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
        setL2Interfaces(l2InterfaceNames(parseConfigResponse(ifaceResult.raw, ifaceSteps)))
        setVlanInterfaces(vlanInterfaceNames(parseConfigResponse(vlanIfaceResult.raw, vlanIfaceSteps)))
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
      const data = readEditor(entry)
      return [
        entry.attributes.name ?? '',
        data.virtualInterface,
        ...data.interfaces,
        ...data.macs.map((item) => `${item.mac} ${item.interfaceName}`)
      ].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const interfaceOptions = useMemo(() => {
    const values = new Set(l2Interfaces)
    if (editor) for (const item of editor.interfaces) values.add(item)
    return [...values]
  }, [editor, l2Interfaces])

  const virtualOptions = useMemo(() => {
    const values = new Set(vlanInterfaces)
    if (editor?.virtualInterface) values.add(editor.virtualInterface)
    return [...values]
  }, [editor, vlanInterfaces])

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      interfaces: [],
      virtualInterface: '',
      macs: [],
      entry: null
    })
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
    const data = readEditor(entry)
    setEditor({
      isNew: true,
      originalName: '',
      name,
      interfaces: [...data.interfaces],
      virtualInterface: data.virtualInterface,
      macs: data.macs.map((item, index) => ({ ...item, key: `mac-copy-${index}-${Date.now()}` })),
      entry: null
    })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<VlanEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const addMac = (): void => {
    if (!editor) return
    if (editor.interfaces.length === 0) {
      setFormError(isEnglish ? 'Select at least one Layer2 interface member before adding a static MAC.' : '请先选择至少一个二层接口成员，再添加静态 MAC。')
      return
    }
    setFormError('')
    updateEditor({
      macs: [...editor.macs, {
        key: `mac-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        mac: '',
        interfaceName: editor.interfaces[0]
      }]
    })
  }

  const updateMac = (key: string, patch: Partial<MacEntry>): void => {
    if (!editor) return
    updateEditor({ macs: editor.macs.map((item) => (item.key === key ? { ...item, ...patch } : item)) })
  }

  const removeMac = (key: string): void => {
    if (!editor) return
    updateEditor({ macs: editor.macs.filter((item) => item.key !== key) })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this VLAN will be lost on close.' : '当前 VLAN 的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a VLAN name.' : '请输入 VLAN 名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 31) {
      setFormError(isEnglish ? 'VLAN name must be 1–31 letters, numbers, dots, underscores or hyphens.' : 'VLAN 名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A VLAN with this name already exists.' : '已存在同名 VLAN。')
      return
    }
    if (editor.interfaces.some((nameValue) => !interfaceOptions.includes(nameValue))) {
      setFormError(isEnglish ? 'Select Layer2 interfaces that exist on this device, or create them first under Network > Interfaces.' : '请选择设备上已存在的二层接口；如列表为空，请先到 网络 > 接口 创建或调整接口模式为 Layer2。')
      return
    }
    if (editor.virtualInterface && !virtualOptions.includes(editor.virtualInterface)) {
      setFormError(isEnglish ? 'Select a VLAN interface that exists on this device, or create it first under Network > Interfaces.' : '请选择设备上已存在的 VLAN 接口；如列表为空，请先到 网络 > 接口 创建 VLAN 接口。')
      return
    }
    const seenMacs = new Set<string>()
    for (const item of editor.macs) {
      const mac = item.mac.trim().toLowerCase()
      if (!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(mac)) {
        setFormError(isEnglish ? `Static MAC “${item.mac || '(empty)'}” is invalid; use the format aa:bb:cc:dd:ee:ff.` : `静态 MAC“${item.mac || '（空）'}”格式无效，请使用 aa:bb:cc:dd:ee:ff 形式。`)
        return
      }
      if (seenMacs.has(mac)) {
        setFormError(isEnglish ? `Duplicate static MAC “${mac}”.` : `静态 MAC“${mac}”重复。`)
        return
      }
      seenMacs.add(mac)
      if (!item.interfaceName || !editor.interfaces.includes(item.interfaceName)) {
        setFormError(isEnglish ? `Static MAC “${mac}” must reference one of this VLAN's member interfaces.` : `静态 MAC“${mac}”必须引用当前 VLAN 的成员接口。`)
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name, interfaces: editor.interfaces.map((item) => item.trim()).filter(Boolean) })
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
          ? isEnglish ? `VLAN “${name}” created (not yet committed).` : `已创建 VLAN“${name}”（尚未提交）。`
          : isEnglish ? `VLAN “${name}” saved (not yet committed).` : `已保存 VLAN“${name}”（尚未提交）。`,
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
      title: isEnglish ? 'Delete VLAN' : '删除 VLAN',
      message: isEnglish ? `Delete VLAN “${name}”?` : `确定删除 VLAN“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Layer2 interfaces or policies referencing this VLAN may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此 VLAN 的二层接口或策略可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete VLAN' : '删除 VLAN',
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
      notify(isEnglish ? `VLAN “${name}” deleted (not yet committed).` : `已删除 VLAN“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  return (
    <div className="page vlans-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > VLANs' : '网络 > VLAN'}
        title={isEnglish ? 'VLANs' : 'VLAN'}
        description={isEnglish ? 'Define VLANs with Layer2 interface members, an optional VLAN virtual interface and static MAC learning entries.' : '定义 VLAN 的二层接口成员、可选 VLAN 虚拟接口以及静态 MAC 地址学习项。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：VLAN 编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load VLANs: ' : 'VLAN 读取失败：'}
          {error}
          <button type="button" className="text-link vlan-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}
      {!loading && l2Interfaces.length === 0 && entries.length > 0 ? (
        <Notice tone="warning">
          {isEnglish ? 'No Layer2 interfaces were found on this device; edit interfaces under Network > Interfaces to set mode Layer2 before adding VLAN members.' : '设备上尚未发现 Layer2 模式接口；请先到 网络 > 接口 将接口模式设为 Layer2，再在 VLAN 中选择成员。'}
        </Notice>
      ) : null}

      <section className="panel vlan-panel">
        <div className="panel-toolbar vlan-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search VLANs, interfaces or MAC addresses...' : '搜索 VLAN、接口或 MAC 地址...'}
          />
          <div className="toolbar-meta vlan-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} VLAN(s)` : `共 ${filteredEntries.length} 个 VLAN`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add VLAN' : '新建 VLAN'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Globe2 size={26} />}
            title={query ? (isEnglish ? 'No matching VLANs' : '没有匹配的 VLAN') : (isEnglish ? 'No VLANs yet' : '还没有 VLAN')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a VLAN by selecting Layer2 interfaces from this device, optionally binding a VLAN interface and adding static MAC entries.'
                  : '新建 VLAN 时直接从设备已有 Layer2 接口中勾选成员，可选绑定 VLAN 虚拟接口并添加静态 MAC 项。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add VLAN' : '新建 VLAN'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table vlan-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'VLAN Name' : 'VLAN 名称'}</th>
                  <th>{isEnglish ? 'Layer2 Interfaces' : 'Layer2 接口成员'}</th>
                  <th>{isEnglish ? 'Virtual Interface' : '虚拟接口'}</th>
                  <th>{isEnglish ? 'Static MACs' : '静态 MAC'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const data = readEditor(entry)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="vlan-name">
                          <span className="vlan-icon"><Globe2 size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td>
                        {data.interfaces.length > 0 ? (
                          <div className="vlan-chips">
                            {data.interfaces.slice(0, 4).map((item) => <code key={item}>{item}</code>)}
                            {data.interfaces.length > 4 ? <span>+{data.interfaces.length - 4}</span> : null}
                          </div>
                        ) : <span className="muted">{isEnglish ? 'None' : '无'}</span>}
                      </td>
                      <td>{data.virtualInterface ? <Badge tone="violet">{data.virtualInterface}</Badge> : <span className="muted">—</span>}</td>
                      <td>{data.macs.length > 0 ? <span className="vlan-mac-count">{isEnglish ? `${data.macs.length} entry(ies)` : `${data.macs.length} 条`}</span> : <span className="muted">{isEnglish ? 'None' : '无'}</span>}</td>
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
              ? isEnglish ? 'Add VLAN' : '新建 VLAN'
              : isEnglish ? `Edit “${editor.name}”` : `编辑 VLAN“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={780}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="vlan-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save VLAN' : '保存 VLAN'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="vlan-editor">
            <section className="vlan-section">
              <div className="vlan-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <Field
                label={isEnglish ? 'VLAN Name' : 'VLAN 名称'}
                required
                hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 31 characters, for example VLAN-USERS.' : '支持字母、数字、点、下划线和短横线，最多 31 个字符，例如 VLAN-USERS。'}
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={31}
                  placeholder={isEnglish ? 'for example VLAN-USERS' : '例如 VLAN-USERS'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
              <div className="vlan-virtual-grid">
                <Field
                  label={isEnglish ? 'VLAN Virtual Interface (optional)' : 'VLAN 虚拟接口（可选）'}
                  hint={isEnglish ? `Choose an existing VLAN interface, for example vlan.100 (${vlanInterfaces.length} available). Create one under Network > Interfaces > VLAN if none exist.` : `从设备现有 VLAN 接口中选择，例如 vlan.100（共 ${vlanInterfaces.length} 个可用）；如无可用项，请先到 网络 > 接口 创建 VLAN 接口。`}
                >
                  <SelectInput
                    value={editor.virtualInterface}
                    aria-label={isEnglish ? 'VLAN virtual interface' : 'VLAN 虚拟接口'}
                    onChange={(event) => updateEditor({ virtualInterface: event.target.value })}
                  >
                    <option value="">{isEnglish ? 'None' : '不指定'}</option>
                    {virtualOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
              </div>
            </section>

            <section className="vlan-section">
              <div className="vlan-section-head">
                <div>
                  <h3>{isEnglish ? 'Layer2 Interface Members' : 'Layer2 接口成员'}</h3>
                  <p>{isEnglish ? `Only Ethernet/aggregate interfaces configured in Layer2 mode are listed (${l2Interfaces.length} available).` : `仅列出设备上已配置为 Layer2 模式的以太网/聚合接口（共 ${l2Interfaces.length} 个可用）。`}</p>
                </div>
                <Badge tone={editor.interfaces.length > 0 ? 'blue' : 'neutral'}>{editor.interfaces.length}</Badge>
              </div>
              {l2Interfaces.length === 0 && editor.interfaces.length === 0 ? (
                <Notice tone="warning">
                  {isEnglish ? 'No Layer2 interfaces found. Change interface modes under Network > Interfaces first.' : '尚未发现 Layer2 模式接口，请先到 网络 > 接口 将接口模式设为 Layer2。'}
                </Notice>
              ) : null}
              <MultiSelect
                value={editor.interfaces}
                onChange={(interfaces) => updateEditor({ interfaces })}
                options={interfaceOptions}
                allowCustom={false}
                exclusiveAny={false}
                placeholder={isEnglish ? 'Select Layer2 interfaces...' : '选择 Layer2 接口...'}
              />
              {editor.interfaces.length > 0 ? (
                <div className="vlan-member-hint">
                  {isEnglish ? `Selected: ${editor.interfaces.join(', ')}` : `已选：${editor.interfaces.join('、')}`}
                </div>
              ) : null}
            </section>

            <section className="vlan-section">
              <div className="vlan-section-head">
                <div>
                  <h3>{isEnglish ? 'Static MAC Entries' : '静态 MAC 项'}</h3>
                  <p>{isEnglish ? 'Bind a MAC address to one of the selected member interfaces.' : '将静态 MAC 地址绑定到当前 VLAN 已选择的某个成员接口。'}</p>
                </div>
                <Button variant="secondary" size="sm" icon={<Plus size={14} />} onClick={addMac} disabled={editor.interfaces.length === 0}>
                  {isEnglish ? 'Add Static MAC' : '添加静态 MAC'}
                </Button>
              </div>
              {editor.macs.length === 0 ? (
                <div className="vlan-empty-note">{isEnglish ? 'No static MAC entries.' : '尚未添加静态 MAC 项。'}</div>
              ) : (
                <div className="vlan-mac-list">
                  {editor.macs.map((item, index) => (
                    <div className="vlan-mac-row" key={item.key}>
                      <TextInput
                        value={item.mac}
                        placeholder="aa:bb:cc:dd:ee:ff"
                        spellCheck={false}
                        autoComplete="off"
                        aria-label={isEnglish ? `Static MAC ${index + 1}` : `静态 MAC ${index + 1}`}
                        onChange={(event) => updateMac(item.key, { mac: event.target.value })}
                      />
                      <SelectInput
                        value={item.interfaceName}
                        aria-label={isEnglish ? `Static MAC ${index + 1} interface` : `静态 MAC ${index + 1} 接口`}
                        onChange={(event) => updateMac(item.key, { interfaceName: event.target.value })}
                      >
                        <option value="">{isEnglish ? 'Select member interface...' : '选择成员接口...'}</option>
                        {editor.interfaces.map((name) => <option key={name} value={name}>{name}</option>)}
                      </SelectInput>
                      <IconButton label={isEnglish ? 'Remove static MAC' : '移除静态 MAC'} tone="danger" onClick={() => removeMac(item.key)}>
                        <Trash2 size={14} />
                      </IconButton>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="vlan-editor-note">
              {isEnglish ? 'Interface and VLAN interface choices are read from the candidate configuration; only Layer2 interfaces can be selected as VLAN members.' : '接口与 VLAN 虚拟接口候选项均从候选配置读取；VLAN 成员仅允许选择 Layer2 模式接口。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
