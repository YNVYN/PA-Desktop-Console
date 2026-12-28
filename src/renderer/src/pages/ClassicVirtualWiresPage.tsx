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
const VIRTUAL_WIRE_BASE = `/config/devices/entry[@name='${DEVICE_NAME}']/network/virtual-wire`
const INTERFACE_BASE = `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface`

type VwEditor = {
  isNew: boolean
  originalName: string
  name: string
  interface1: string
  interface2: string
  tagAllowed: string
  multicastFirewalling: boolean
  linkStatePassthrough: boolean
  entry: XmlElement | null
}

type VwRow = {
  name: string
  interface1: string
  interface2: string
  tagAllowed: string
  multicastFirewalling: boolean
  linkStatePassthrough: boolean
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

function readBool(parent: XmlElement | null | undefined, tag: string, fallback: boolean): boolean {
  const node = childOf(parent, tag)
  if (!node) return fallback
  return readText(node, 'enable') === 'yes'
}

function interfaceNameSet(node: XmlElement | null): string[] {
  if (!node) return []
  const names = new Set<string>()
  for (const container of node.children) {
    if (!['ethernet', 'aggregate-ethernet'].includes(container.tag)) continue
    for (const child of container.children) {
      if (child.tag === 'entry' && child.attributes.name && childOf(child, 'virtual-wire')) names.add(child.attributes.name)
    }
  }
  return [...names].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
}

function parseRanges(value: string): number[] | null {
  const tokens = value.split(',').map((part) => part.trim()).filter(Boolean)
  const numbers: number[] = []
  for (const token of tokens) {
    const single = /^(\d{1,4})$/.exec(token)
    if (single) {
      const n = Number(single[1])
      if (n < 0 || n > 4094) return null
      numbers.push(n)
      continue
    }
    const range = /^(\d{1,4})-(\d{1,4})$/.exec(token)
    if (!range) return null
    const start = Number(range[1])
    const end = Number(range[2])
    if (start < 0 || end > 4094 || start > end) return null
    for (let n = start; n <= end; n += 1) numbers.push(n)
  }
  return numbers
}

function readEditor(entry: XmlElement): Pick<VwEditor, 'interface1' | 'interface2' | 'tagAllowed' | 'multicastFirewalling' | 'linkStatePassthrough'> {
  return {
    interface1: readText(entry, 'interface1'),
    interface2: readText(entry, 'interface2'),
    tagAllowed: readText(entry, 'tag-allowed'),
    multicastFirewalling: readBool(entry, 'multicast-firewalling', false),
    linkStatePassthrough: readBool(entry, 'link-state-pass-through', true)
  }
}

function applyEditor(editor: VwEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  setText(entry, 'interface1', editor.interface1)
  setText(entry, 'interface2', editor.interface2)
  setText(entry, 'tag-allowed', editor.tagAllowed.trim())
  let multicast = childOf(entry, 'multicast-firewalling')
  if (!multicast) {
    multicast = emptyElement('multicast-firewalling')
    entry.children.push(multicast)
  }
  setText(multicast, 'enable', editor.multicastFirewalling ? 'yes' : 'no')
  let linkState = childOf(entry, 'link-state-pass-through')
  if (!linkState) {
    linkState = emptyElement('link-state-pass-through')
    entry.children.push(linkState)
  }
  setText(linkState, 'enable', editor.linkStatePassthrough ? 'yes' : 'no')
  return entry
}

function csvCell(value: string): string {
  return `"${String(value).replace(/"/g, '""')}"`
}

export function ClassicVirtualWiresPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedEntries, setSelectedEntries] = useState<string[]>([])
  const [editor, setEditor] = useState<VwEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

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
        const [vwResult, ifaceResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: VIRTUAL_WIRE_BASE })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: INTERFACE_BASE })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(vwResult.raw, [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'network' },
          { key: 'virtual-wire' }
        ])
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
        const ifaceSteps: PathStep[] = [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'network' },
          { key: 'interface' }
        ]
        setInterfaces(interfaceNameSet(parseConfigResponse(ifaceResult.raw, ifaceSteps)))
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

  const rows = useMemo<VwRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return [...entries]
      .sort((left, right) =>
        (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
      )
      .map((entry) => ({
        name: entry.attributes.name ?? '',
        ...readEditor(entry)
      }))
      .filter((row) => {
        if (!needle) return true
        return [row.name, row.interface1, row.interface2, row.tagAllowed].join(' ').toLowerCase().includes(needle)
      })
  }, [entries, query])

  const interfaceOptions = useMemo(() => {
    const values = new Set(interfaces)
    if (editor?.interface1) values.add(editor.interface1)
    if (editor?.interface2) values.add(editor.interface2)
    return [...values]
  }, [editor, interfaces])

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      interface1: '',
      interface2: '',
      tagAllowed: '',
      multicastFirewalling: false,
      linkStatePassthrough: true,
      entry: null
    })
    setDirty(false)
    setFormError('')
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
  }

  const updateEditor = (patch: Partial<VwEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this virtual wire will be lost on close.' : '当前虚拟线路的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a virtual wire name.' : '请输入虚拟线路名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 31) {
      setFormError(isEnglish ? 'Virtual wire name must be 1–31 letters, numbers, dots, underscores or hyphens.' : '虚拟线路名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A virtual wire with this name already exists.' : '已存在同名虚拟线路。')
      return
    }
    if (!editor.interface1 || !editor.interface2) {
      setFormError(isEnglish ? 'Select both interfaces for the virtual wire.' : '请为虚拟线路选择两个接口。')
      return
    }
    if (editor.interface1 === editor.interface2) {
      setFormError(isEnglish ? 'Interface 1 and Interface 2 must be different.' : '接口 1 与接口 2 不能相同。')
      return
    }
    if (!interfaceOptions.includes(editor.interface1) || !interfaceOptions.includes(editor.interface2)) {
      setFormError(isEnglish ? 'Select interfaces that exist on this device, or create them first under Network > Interfaces.' : '请选择处于 Virtual Wire 模式且存在的接口；如列表为空，请先到 网络 > 接口 创建/编辑接口。')
      return
    }
    const tags = editor.tagAllowed.trim()
    if (tags && parseRanges(tags) === null) {
      setFormError(isEnglish ? 'Allowed VLAN tags must be numbers or ranges between 0 and 4094, for example 1-100,200.' : '允许的 VLAN 标签必须是 0–4094 的数字或范围，例如 1-100,200。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: VIRTUAL_WIRE_BASE, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${VIRTUAL_WIRE_BASE}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `Virtual wire “${name}” created (not yet committed).` : `已创建虚拟线路“${name}”（尚未提交）。`
          : isEnglish ? `Virtual wire “${name}” saved (not yet committed).` : `已保存虚拟线路“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setDirty(false)
      setFormError('')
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
      title: isEnglish ? 'Delete Virtual Wire' : '删除虚拟线路',
      message: names.length === 1
        ? (isEnglish ? `Delete virtual wire “${names[0]}”?` : `确定删除虚拟线路“${names[0]}”吗？`)
        : (isEnglish ? `Delete ${names.length} selected virtual wires?` : `确定删除选中的 ${names.length} 条虚拟线路吗？`),
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Zones or policies referencing this virtual wire pair may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此虚拟线路接口对的安全域或策略可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete Virtual Wire' : '删除虚拟线路',
      danger: true
    })
    if (!ok) return
    try {
      for (const name of names) {
        await unwrap(
          window.pa.executeRawApi({
            action: 'delete',
            xpath: `${VIRTUAL_WIRE_BASE}/entry[@name='${name.replace(/'/g, '&apos;')}']`
          })
        )
      }
      notify(
        names.length === 1
          ? isEnglish ? `Virtual wire “${names[0]}” deleted (not yet committed).` : `已删除虚拟线路“${names[0]}”（尚未提交）。`
          : isEnglish ? `${names.length} virtual wires deleted (not yet committed).` : `已删除 ${names.length} 条虚拟线路（尚未提交）。`,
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
    const header = ['Name', 'Interface1', 'Interface2', 'Tag Allowed', 'Multicast Firewalling', 'Link State Pass Through']
    const lines = rows.map((row) => [
      row.name,
      row.interface1,
      row.interface2,
      row.tagAllowed,
      row.multicastFirewalling ? 'yes' : 'no',
      row.linkStatePassthrough ? 'yes' : 'no'
    ].map(csvCell).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'virtual-wires.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const tagDisplay = (value: string): string => {
    const trimmed = value.trim()
    return trimmed === '' || trimmed === '0' ? 'default' : trimmed
  }

  const columns = [
    {
      key: 'name',
      label: isEnglish ? 'NAME' : '名称',
      width: 220,
      render: (row: VwRow) => (
        <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); const entry = entries.find((item) => (item.attributes.name ?? '') === row.name); if (entry) openEdit(entry) }}>{row.name}</button>
      )
    },
    { key: 'interface1', label: isEnglish ? 'INTERFACE1' : '接口1', width: 190, render: (row: VwRow) => row.interface1 },
    { key: 'interface2', label: isEnglish ? 'INTERFACE2' : '接口2', width: 190, render: (row: VwRow) => row.interface2 },
    { key: 'tagAllowed', label: isEnglish ? 'TAG ALLOWED' : '允许的标签', width: 200, render: (row: VwRow) => tagDisplay(row.tagAllowed) },
    { key: 'multicast', label: isEnglish ? 'MULTICAST FIREWALLING' : '组播防火墙', width: 200, render: (row: VwRow) => row.multicastFirewalling ? 'yes' : 'no' },
    { key: 'linkState', label: isEnglish ? 'LINK STATE PASS THROUGH' : '链路状态透传', width: 200, render: (row: VwRow) => row.linkStatePassthrough ? 'yes' : 'no' }
  ]

  return (
    <div className="cwui-page cwui-vwire-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：虚拟线路编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load virtual wires: ' : '虚拟线路读取失败：'}{error}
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
          title={isEnglish ? 'Virtual Wire' : '虚拟线路'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline || !editor.name.trim()}
          confirmLabel={isEnglish ? 'OK' : '确定'}
          cancelLabel={isEnglish ? 'Cancel' : '取消'}
          width={500}
        >
          <div className="cwui-form cwui-vwire-editor">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input
                id="cw-vwire-name"
                className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`}
                value={editor.name}
                disabled={!editor.isNew}
                maxLength={31}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </CwFormRow>
            <CwFormRow label="Interface1">
              <select
                id="cw-vwire-interface1"
                className="cwui-select"
                value={editor.interface1}
                onChange={(event) => updateEditor({ interface1: event.target.value })}
              >
                <option value="">{isEnglish ? 'None' : '无'}</option>
                {interfaceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label="Interface2">
              <select
                id="cw-vwire-interface2"
                className="cwui-select"
                value={editor.interface2}
                onChange={(event) => updateEditor({ interface2: event.target.value })}
              >
                <option value="">{isEnglish ? 'None' : '无'}</option>
                {interfaceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Tag Allowed' : '允许的标签'}>
              <input
                id="cw-vwire-tag"
                className="cwui-input"
                value={editor.tagAllowed}
                spellCheck={false}
                autoComplete="off"
                placeholder="[0 - 4094]"
                onChange={(event) => updateEditor({ tagAllowed: event.target.value })}
              />
            </CwFormRow>
            <div className="cwui-vwire-tag-help">
              {isEnglish
                ? 'Enter either integers (e.g. 10) or ranges (100-200) separated by commas. Integer values can be between 0 and 4094.'
                : '输入整数（例如 10）或范围（100-200），多个值用逗号分隔。整数值必须在 0 到 4094 之间。'}
            </div>
            <CwFormRow label="">
              <label className="cwui-check"><input id="cw-vwire-multicast" type="checkbox" checked={editor.multicastFirewalling} onChange={(event) => updateEditor({ multicastFirewalling: event.target.checked })} /><span>{isEnglish ? 'Multicast Firewalling' : '组播防火墙'}</span></label>
            </CwFormRow>
            <CwFormRow label="">
              <label className="cwui-check"><input id="cw-vwire-linkstate" type="checkbox" checked={editor.linkStatePassthrough} onChange={(event) => updateEditor({ linkStatePassthrough: event.target.checked })} /><span>{isEnglish ? 'Link State Pass Through' : '链路状态透传'}</span></label>
            </CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
