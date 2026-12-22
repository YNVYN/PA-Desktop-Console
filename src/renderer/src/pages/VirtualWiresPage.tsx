import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeftRight,
  Copy,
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
import './VirtualWiresPage.css'

const DEVICE_NAME = 'localhost.localdomain'

interface VwEditor {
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

function interfaceNameSet(node: XmlElement | null): string[] {
  if (!node) return []
  const names = new Set<string>()
  for (const container of node.children) {
    if (['ethernet', 'aggregate-ethernet'].includes(container.tag)) {
      for (const child of container.children) {
        if (child.tag === 'entry' && child.attributes.name && childOf(child, 'virtual-wire')) {
          names.add(child.attributes.name)
        }
      }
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

function canonicalTags(value: string): string {
  const numbers = parseRanges(value)
  if (!numbers || numbers.length === 0) return value.trim()
  return String(numbers[0])
}

function defaultEditor(): Omit<VwEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  return {
    interface1: '',
    interface2: '',
    tagAllowed: '',
    multicastFirewalling: false,
    linkStatePassthrough: true
  }
}

function readEditor(entry: XmlElement): Omit<VwEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  const multicast = childOf(entry, 'multicast-firewalling')
  const linkState = childOf(entry, 'link-state-pass-through')
  return {
    interface1: readText(entry, 'interface1'),
    interface2: readText(entry, 'interface2'),
    tagAllowed: readText(entry, 'tag-allowed'),
    multicastFirewalling: multicast ? readText(multicast, 'enable') === 'yes' : false,
    linkStatePassthrough: linkState ? readText(linkState, 'enable') === 'yes' : true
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

export function VirtualWiresPage(): JSX.Element {
  const { session, offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'virtual-wire' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/virtual-wire`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [interfaces, setInterfaces] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<VwEditor | null>(null)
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
        const ifaceXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface`
        const [result, ifaceResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: ifaceXPath })).catch((ifaceError) => {
            if (isMissingNodeError(ifaceError)) return { raw: '' } as { raw: string }
            throw ifaceError
          })
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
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
  }, [baseXPath, reloadKey, steps])

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((entry) =>
      [
        entry.attributes.name ?? '',
        readText(entry, 'interface1'),
        readText(entry, 'interface2'),
        readText(entry, 'tag-allowed')
      ].join(' ').toLowerCase().includes(needle)
    )
  }, [entries, query])

  const interfaceOptions = useMemo(() => {
    const values = new Set(interfaces)
    if (editor) {
      if (editor.interface1) values.add(editor.interface1)
      if (editor.interface2) values.add(editor.interface2)
    }
    return [...values]
  }, [editor, interfaces])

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
    if (!interfaces.includes(editor.interface1) || !interfaces.includes(editor.interface2)) {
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
          ? isEnglish ? `Virtual wire “${name}” created (not yet committed).` : `已创建虚拟线路“${name}”（尚未提交）。`
          : isEnglish ? `Virtual wire “${name}” saved (not yet committed).` : `已保存虚拟线路“${name}”（尚未提交）。`,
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
      title: isEnglish ? 'Delete Virtual Wire' : '删除虚拟线路',
      message: isEnglish ? `Delete virtual wire “${name}”?` : `确定删除虚拟线路“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Zones or policies referencing this virtual wire pair may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此虚拟线路接口对的安全域或策略可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete Virtual Wire' : '删除虚拟线路',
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
      notify(isEnglish ? `Virtual wire “${name}” deleted (not yet committed).` : `已删除虚拟线路“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const readBool = (entry: XmlElement, tag: string, fallback: boolean): boolean => {
    const node = childOf(entry, tag)
    if (!node) return fallback
    return readText(node, 'enable') === 'yes'
  }

  return (
    <div className="page virtual-wires-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > Virtual Wires' : '网络 > 虚拟线路'}
        title={isEnglish ? 'Virtual Wires' : '虚拟线路'}
        description={isEnglish ? 'Pair two interfaces as a transparent virtual wire and control VLAN tag ranges, multicast firewalling and link-state passthrough.' : '将两个接口组成透明虚拟线路，并配置允许的 VLAN 标签范围、组播防火墙与链路状态透传。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：虚拟线路编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load virtual wires: ' : '虚拟线路读取失败：'}
          {error}
          <button type="button" className="text-link vw-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel vw-panel">
        <div className="panel-toolbar vw-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search virtual wires or interfaces...' : '搜索虚拟线路或接口...'}
          />
          <div className="toolbar-meta vw-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} virtual wire(s)` : `共 ${filteredEntries.length} 条虚拟线路`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add Virtual Wire' : '新建虚拟线路'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<ArrowLeftRight size={26} />}
            title={query ? (isEnglish ? 'No matching virtual wires' : '没有匹配的虚拟线路') : (isEnglish ? 'No virtual wires yet' : '还没有虚拟线路')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Pick two existing interfaces, optionally limit allowed VLAN tags, and control multicast/link-state behavior.'
                  : '从设备现有接口中直接选择一对接口，可选填写允许的 VLAN 标签范围，无需了解接口或范围格式。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add Virtual Wire' : '新建虚拟线路'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table vw-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Virtual Wire' : '虚拟线路'}</th>
                  <th>{isEnglish ? 'Interfaces' : '接口对'}</th>
                  <th>{isEnglish ? 'Allowed VLAN Tags' : '允许的 VLAN 标签'}</th>
                  <th>{isEnglish ? 'Options' : '选项'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const data = readEditor(entry)
                  const multicast = readBool(entry, 'multicast-firewalling', false)
                  const linkState = readBool(entry, 'link-state-pass-through', true)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="vw-name">
                          <span className="vw-icon"><ArrowLeftRight size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td>
                        <div className="vw-pair">
                          <code>{data.interface1 || '—'}</code>
                          <span aria-hidden="true">↔</span>
                          <code>{data.interface2 || '—'}</code>
                        </div>
                      </td>
                      <td>{data.tagAllowed ? <Badge tone="blue">{data.tagAllowed}</Badge> : <span className="muted">{isEnglish ? 'All (default)' : '全部（默认）'}</span>}</td>
                      <td>
                        <div className="vw-options">
                          {multicast ? <Badge tone="amber">{isEnglish ? 'Multicast Firewalling' : '组播防火墙'}</Badge> : null}
                          {linkState ? <Badge tone="green">{isEnglish ? 'Link State Passthrough' : '链路状态透传'}</Badge> : null}
                          {!multicast && !linkState ? <span className="muted">—</span> : null}
                        </div>
                      </td>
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
              ? isEnglish ? 'Add Virtual Wire' : '新建虚拟线路'
              : isEnglish ? `Edit “${editor.name}”` : `编辑虚拟线路“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={760}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="vw-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Virtual Wire' : '保存虚拟线路'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="vw-editor">
            <section className="vw-section">
              <div className="vw-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <Field
                label={isEnglish ? 'Virtual Wire Name' : '虚拟线路名称'}
                required
                hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 31 characters, for example VW-TRUST-UNTRUST.' : '支持字母、数字、点、下划线和短横线，最多 31 个字符，例如 VW-TRUST-UNTRUST。'}
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={31}
                  placeholder={isEnglish ? 'for example VW-TRUST-UNTRUST' : '例如 VW-TRUST-UNTRUST'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
              {interfaces.length === 0 ? (
                <Notice tone="warning">
                  {isEnglish ? 'No interfaces were found in the candidate configuration. Create two interfaces under Network > Interfaces first.' : '候选配置中尚未找到处于 Virtual Wire 模式的接口。请先到 网络 > 接口 创建两个接口并把模式设为 Virtual Wire。'}
                </Notice>
              ) : null}
              <div className="vw-interface-grid">
                <Field label={isEnglish ? 'Interface 1' : '接口 1'} required hint={isEnglish ? `Existing interfaces on this device (${interfaces.length} available).` : `从处于 Virtual Wire 模式的已有接口中选择（共 ${interfaces.length} 个可用）。`}>
                  <SelectInput
                    value={editor.interface1}
                    aria-label={isEnglish ? 'Interface 1' : '接口 1'}
                    onChange={(event) => updateEditor({ interface1: event.target.value })}
                  >
                    <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
                    {interfaceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
                <div className="vw-pair-arrow" aria-hidden="true"><ArrowLeftRight size={18} /></div>
                <Field label={isEnglish ? 'Interface 2' : '接口 2'} required hint={isEnglish ? 'Must differ from Interface 1.' : '不能与接口 1 相同。'}>
                  <SelectInput
                    value={editor.interface2}
                    aria-label={isEnglish ? 'Interface 2' : '接口 2'}
                    onChange={(event) => updateEditor({ interface2: event.target.value })}
                  >
                    <option value="">{isEnglish ? 'Select an interface...' : '请选择接口...'}</option>
                    {interfaceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </SelectInput>
                </Field>
              </div>
            </section>

            <section className="vw-section">
              <div className="vw-section-head">
                <div>
                  <h3>{isEnglish ? 'Traffic Behavior' : '流量行为'}</h3>
                  <p>{isEnglish ? 'Optionally restrict allowed 802.1Q tags and control non-unicast firewalling and link-state propagation.' : '可选择允许的 802.1Q 标签范围，并控制非单播防火墙与链路状态透传。'}</p>
                </div>
              </div>
              <Field
                label={isEnglish ? 'Allowed VLAN Tags (optional)' : '允许的 VLAN 标签（可选）'}
                hint={isEnglish ? '0–4094; separate numbers or ranges with commas, for example 1-100,200. Leave blank for the platform default.' : '0–4094；多个数字或范围用逗号分隔，例如 1-100,200；留空使用平台默认值。'}
              >
                <TextInput
                  value={editor.tagAllowed}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder={isEnglish ? 'for example 1-100,200' : '例如 1-100,200'}
                  onChange={(event) => updateEditor({ tagAllowed: event.target.value })}
                />
              </Field>
              <div className="vw-toggles">
                <div>
                  <Checkbox
                    checked={editor.multicastFirewalling}
                    onChange={(event) => updateEditor({ multicastFirewalling: event.target.checked })}
                    label={isEnglish ? 'Enable Multicast Firewalling' : '启用组播防火墙'}
                  />
                  <small>{isEnglish ? 'Firewall non-unicast traffic between the virtual wire interfaces.' : '对虚拟线路接口之间的非单播流量执行防火墙检查。'}</small>
                </div>
                <div>
                  <Checkbox
                    checked={editor.linkStatePassthrough}
                    onChange={(event) => updateEditor({ linkStatePassthrough: event.target.checked })}
                    label={isEnglish ? 'Link-State Passthrough' : '链路状态透传'}
                  />
                  <small>{isEnglish ? 'Propagate link up/down changes between the two interfaces.' : '在两个接口之间透传链路 up/down 状态变化。'}</small>
                </div>
              </div>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="vw-editor-note">
              {isEnglish ? 'Only interfaces configured in Virtual Wire mode are listed; create or edit interfaces under Network > Interfaces first.' : '仅列出处于 Virtual Wire 模式的接口；请先在 网络 > 接口 页面创建或编辑接口。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
