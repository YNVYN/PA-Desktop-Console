import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, FileDown } from 'lucide-react'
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
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'
import './ClassicVlanVwire.css'

const DEVICE_NAME = 'localhost.localdomain'
const VLAN_BASE = `/config/devices/entry[@name='${DEVICE_NAME}']/network/vlan`
const INTERFACE_BASE = `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface`

type MacEntry = {
  key: string
  mac: string
  interfaceName: string
}

type VlanEditor = {
  isNew: boolean
  originalName: string
  name: string
  interfaces: string[]
  virtualInterface: string
  macs: MacEntry[]
  entry: XmlElement | null
}

type VlanRow = {
  name: string
  interfaces: string[]
  virtualInterface: string
}

type InterfaceRow = {
  key: string
  value: string
}

type MacRow = {
  key: string
  mac: string
  interfaceName: string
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
    .map((child) => child.attributes.name ?? '')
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

function newMacKey(): string {
  return `mac-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

function csvCell(value: string): string {
  return `"${String(value).replace(/"/g, '""')}"`
}

export function ClassicVlansPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [l2Interfaces, setL2Interfaces] = useState<string[]>([])
  const [vlanInterfaces, setVlanInterfaces] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedEntries, setSelectedEntries] = useState<string[]>([])
  const [editor, setEditor] = useState<VlanEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [selectedInterfaceKeys, setSelectedInterfaceKeys] = useState<string[]>([])
  const [selectedMacKeys, setSelectedMacKeys] = useState<string[]>([])

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    setSelectedEntries([])
  }, [query])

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
        const [vlanResult, ifaceResult, vlanIfaceResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: VLAN_BASE })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: INTERFACE_BASE })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${INTERFACE_BASE}/vlan` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(vlanResult.raw, [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'network' },
          { key: 'vlan' }
        ])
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
  }, [reloadKey])

  const rows = useMemo<VlanRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return [...entries]
      .sort((left, right) =>
        (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
      )
      .map((entry) => {
        const data = readEditor(entry)
        return {
          name: entry.attributes.name ?? '',
          interfaces: data.interfaces,
          virtualInterface: data.virtualInterface
        }
      })
      .filter((row) => {
        if (!needle) return true
        return [row.name, row.virtualInterface, ...row.interfaces].join(' ').toLowerCase().includes(needle)
      })
  }, [entries, query])

  const interfaceOptions = useMemo(() => {
    const values = new Set(l2Interfaces)
    for (const value of editor?.interfaces ?? []) if (value.trim()) values.add(value)
    return [...values]
  }, [l2Interfaces, editor])

  const vlanInterfaceOptions = useMemo(() => {
    const values = new Set(vlanInterfaces)
    if (editor?.virtualInterface) values.add(editor.virtualInterface)
    return [...values]
  }, [editor, vlanInterfaces])

  const interfaceRows = useMemo<InterfaceRow[]>(
    () => (editor?.interfaces ?? []).map((value, index) => ({ key: String(index), value })),
    [editor]
  )

  const macRows = useMemo<MacRow[]>(
    () => (editor?.macs ?? []).map((item) => ({ key: item.key, mac: item.mac, interfaceName: item.interfaceName })),
    [editor]
  )

  const macInterfaceOptions = useMemo(() => {
    const values = new Set((editor?.interfaces ?? []).map((item) => item.trim()).filter(Boolean))
    for (const item of editor?.macs ?? []) if (item.interfaceName) values.add(item.interfaceName)
    return [...values]
  }, [editor])

  const clearEditorSelections = (): void => {
    setSelectedInterfaceKeys([])
    setSelectedMacKeys([])
  }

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
    clearEditorSelections()
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({
      isNew: false,
      originalName: name,
      name,
      ...readEditor(entry),
      entry: cloneElement(entry)
    })
    setDirty(false)
    setFormError('')
    clearEditorSelections()
  }

  const updateEditor = (patch: Partial<VlanEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const updateInterfaceRow = (index: number, value: string): void => {
    if (!editor) return
    updateEditor({
      interfaces: editor.interfaces.map((item, itemIndex) => itemIndex === index ? value : item)
    })
  }

  const addInterfaceRow = (): void => {
    if (!editor) return
    const next = [...editor.interfaces, '']
    updateEditor({ interfaces: next })
    setSelectedInterfaceKeys([String(next.length - 1)])
  }

  const removeSelectedInterfaceRows = (): void => {
    if (!editor || selectedInterfaceKeys.length === 0) return
    const selected = new Set(selectedInterfaceKeys)
    updateEditor({ interfaces: editor.interfaces.filter((_, index) => !selected.has(String(index))) })
    setSelectedInterfaceKeys([])
  }

  const addMacRow = (): void => {
    if (!editor) return
    const member = editor.interfaces.find((item) => item.trim())
    if (!member) {
      setFormError(isEnglish ? 'Add at least one Layer2 interface member before adding a static MAC.' : '请先添加至少一个二层接口成员，再添加静态 MAC。')
      return
    }
    const row: MacEntry = { key: newMacKey(), mac: '', interfaceName: member.trim() }
    updateEditor({ macs: [...editor.macs, row] })
    setSelectedMacKeys([row.key])
  }

  const updateMacRow = (key: string, patch: Partial<MacEntry>): void => {
    if (!editor) return
    updateEditor({ macs: editor.macs.map((item) => item.key === key ? { ...item, ...patch } : item) })
  }

  const removeSelectedMacRows = (): void => {
    if (!editor || selectedMacKeys.length === 0) return
    const selected = new Set(selectedMacKeys)
    updateEditor({ macs: editor.macs.filter((item) => !selected.has(item.key)) })
    setSelectedMacKeys([])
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
    clearEditorSelections()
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
    const interfaces = editor.interfaces.map((item) => item.trim()).filter(Boolean)
    if (new Set(interfaces).size !== interfaces.length) {
      setFormError(isEnglish ? 'Each Layer2 interface can be selected only once.' : '同一个二层接口只能选择一次。')
      return
    }
    if (interfaces.some((value) => !interfaceOptions.includes(value))) {
      setFormError(isEnglish ? 'Select Layer2 interfaces that exist on this device, or create them first under Network > Interfaces.' : '请选择设备上已存在的二层接口；如列表为空，请先到 网络 > 接口 创建或调整接口模式为 Layer2。')
      return
    }
    if (editor.virtualInterface && !vlanInterfaceOptions.includes(editor.virtualInterface)) {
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
      if (!item.interfaceName || !interfaces.includes(item.interfaceName)) {
        setFormError(isEnglish ? `Static MAC “${mac}” must reference one of this VLAN's member interfaces.` : `静态 MAC“${mac}”必须引用当前 VLAN 的成员接口。`)
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name, interfaces })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: VLAN_BASE, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${VLAN_BASE}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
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
      setFormError('')
      clearEditorSelections()
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedEntries.length === 0) return
    const names = entries
      .filter((entry) => selectedEntries.includes(entry.attributes.name ?? ''))
      .map((entry) => entry.attributes.name ?? '')
    if (names.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete VLAN' : '删除 VLAN',
      message: names.length === 1
        ? (isEnglish ? `Delete VLAN “${names[0]}”?` : `确定删除 VLAN“${names[0]}”吗？`)
        : (isEnglish ? `Delete ${names.length} selected VLANs?` : `确定删除选中的 ${names.length} 个 VLAN 吗？`),
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Layer2 interfaces or policies referencing this VLAN may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此 VLAN 的二层接口或策略可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete VLAN' : '删除 VLAN',
      danger: true
    })
    if (!ok) return
    try {
      for (const name of names) {
        await unwrap(
          window.pa.executeRawApi({
            action: 'delete',
            xpath: `${VLAN_BASE}/entry[@name='${name.replace(/'/g, '&apos;')}']`
          })
        )
      }
      notify(
        names.length === 1
          ? isEnglish ? `VLAN “${names[0]}” deleted (not yet committed).` : `已删除 VLAN“${names[0]}”（尚未提交）。`
          : isEnglish ? `${names.length} VLANs deleted (not yet committed).` : `已删除 ${names.length} 个 VLAN（尚未提交）。`,
        'success'
      )
      setSelectedEntries([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
      reload()
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Interfaces', 'VLAN Interface']
    const lines = rows.map((row) => [row.name, row.interfaces.join('; '), row.virtualInterface].map(csvCell).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'vlans.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    {
      key: 'name',
      label: isEnglish ? 'NAME' : '名称',
      width: 430,
      render: (row: VlanRow) => (
        <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); const entry = entries.find((item) => (item.attributes.name ?? '') === row.name); if (entry) openEdit(entry) }}>{row.name}</button>
      )
    },
    {
      key: 'interfaces',
      label: isEnglish ? 'INTERFACES' : '接口',
      width: 390,
      multiline: true,
      render: (row: VlanRow) => row.interfaces.length > 0
        ? <div className="cwui-vlan-interface-list">{row.interfaces.map((name, index) => <div key={`${name}-${index}`}>{name}</div>)}</div>
        : '—'
    },
    {
      key: 'vlanInterface',
      label: isEnglish ? 'VLAN INTERFACE' : 'VLAN 接口',
      width: 390,
      render: (row: VlanRow) => row.virtualInterface || '—'
    }
  ]

  const interfaceColumns = [
    {
      key: 'interface',
      label: isEnglish ? 'INTERFACES' : '接口',
      render: (row: InterfaceRow) => (
        <select
          className="cwui-select cwui-vlan-interface-select"
          aria-label={isEnglish ? 'VLAN member interface' : 'VLAN 成员接口'}
          value={row.value}
          onChange={(event) => updateInterfaceRow(Number(row.key), event.target.value)}
        >
          <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
          {interfaceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      )
    }
  ]

  const macColumns = [
    {
      key: 'mac',
      label: isEnglish ? 'MAC ADDRESS' : 'MAC 地址',
      render: (row: MacRow) => (
        <input
          className="cwui-input cwui-vlan-mac-input"
          aria-label={isEnglish ? 'Static MAC address' : '静态 MAC 地址'}
          value={row.mac}
          spellCheck={false}
          placeholder="aa:bb:cc:dd:ee:ff"
          onChange={(event) => updateMacRow(row.key, { mac: event.target.value })}
        />
      )
    },
    {
      key: 'interface',
      label: isEnglish ? 'INTERFACE' : '接口',
      render: (row: MacRow) => (
        <select
          className="cwui-select cwui-vlan-mac-interface"
          aria-label={isEnglish ? 'Static MAC interface' : '静态 MAC 接口'}
          value={row.interfaceName}
          onChange={(event) => updateMacRow(row.key, { interfaceName: event.target.value })}
        >
          <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
          {macInterfaceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      )
    }
  ]

  return (
    <div className="cwui-page cwui-vlan-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：VLAN 编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load VLANs: ' : 'VLAN 读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid
        groups={[{ columns }]}
        rows={rows}
        rowKey={(row) => row.name}
        selectedKeys={selectedEntries}
        onSelectKeys={setSelectedEntries}
        loading={loading}
        isEnglish={isEnglish}
      />
      <CwActionBar actions={[
        { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline || loading },
        { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || loading || selectedEntries.length === 0 },
        { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
      ]} />
      {editor ? (
        <CwDialog
          title="VLAN"
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline || !editor.name.trim()}
          confirmLabel={isEnglish ? 'OK' : '确定'}
          cancelLabel={isEnglish ? 'Cancel' : '取消'}
          width={500}
        >
          <div className="cwui-form cwui-vlan-editor">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input
                id="cw-vlan-name"
                className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`}
                value={editor.name}
                disabled={!editor.isNew}
                maxLength={31}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'VLAN Interface' : 'VLAN 接口'}>
              <select
                id="cw-vlan-interface"
                className="cwui-select"
                value={editor.virtualInterface}
                onChange={(event) => updateEditor({ virtualInterface: event.target.value })}
              >
                <option value="">{isEnglish ? 'None' : '无'}</option>
                {vlanInterfaceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </CwFormRow>
            <div className="cwui-vlan-editor-grids">
              <div className="cwui-vlan-subgrid">
                <div className="cwui-vlan-subgrid-title" aria-hidden="true" />
                <CwGrid
                  groups={[{ columns: interfaceColumns }]}
                  rows={interfaceRows}
                  rowKey={(row) => row.key}
                  selectedKeys={selectedInterfaceKeys}
                  onSelectKeys={setSelectedInterfaceKeys}
                  isEnglish={isEnglish}
                />
                <div className="cwui-vlan-subgrid-tools">
                  <button type="button" className="cwui-vlan-grid-tool" onClick={addInterfaceRow}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
                  <button type="button" className="cwui-vlan-grid-tool" onClick={removeSelectedInterfaceRows} disabled={selectedInterfaceKeys.length === 0}><CircleMinus size={12} />{isEnglish ? 'Delete' : '删除'}</button>
                </div>
              </div>
              <div className="cwui-vlan-subgrid">
                <div className="cwui-vlan-subgrid-title">{isEnglish ? 'Static MAC Configuration' : '静态 MAC 配置'}</div>
                <CwGrid
                  groups={[{ columns: macColumns }]}
                  rows={macRows}
                  rowKey={(row) => row.key}
                  selectedKeys={selectedMacKeys}
                  onSelectKeys={setSelectedMacKeys}
                  isEnglish={isEnglish}
                />
                <div className="cwui-vlan-subgrid-tools">
                  <button type="button" className="cwui-vlan-grid-tool" onClick={addMacRow}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
                  <button type="button" className="cwui-vlan-grid-tool" onClick={removeSelectedMacRows} disabled={selectedMacKeys.length === 0}><CircleMinus size={12} />{isEnglish ? 'Delete' : '删除'}</button>
                </div>
              </div>
            </div>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
