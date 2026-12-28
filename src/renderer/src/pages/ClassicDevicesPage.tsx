import type { ComponentType, JSX, ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Copy, FileDown, Search } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement, isMissingNodeError, parseConfigResponse, serializeElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import { ConfigSchemaPage } from './ConfigSchemaPage'
import './classic/cwui.css'
import './ClassicObjectsMisc.css'
import './ClassicObjectsMisc2.css'

export const OBJECT_MISC_DEVICE_NAME = 'localhost.localdomain'

export interface ObjectMiscRow {
  key: string
  name: string
  location: string
  source: 'vsys' | 'predefined'
  entry: XmlElement
}

export interface ObjectMiscColumn {
  key: string
  label: string
  labelZh: string
  width?: number
  value: (row: ObjectMiscRow, isEnglish: boolean) => string
}

export interface ObjectMiscColumnGroup {
  label?: string
  labelZh?: string
  columns: ObjectMiscColumn[]
}

export interface ObjectMiscPredefinedSource {
  xpath: string
  steps: PathStep[]
}

export type ObjectMiscActionKey = 'add' | 'delete' | 'clone' | 'export'

export interface ObjectMiscDetailProps {
  row: ObjectMiscRow | null
  isNew: boolean
  readOnly: boolean
  isEnglish: boolean
  baseXPath: string
  steps: PathStep[]
  vsysName: string
  existingNames: string[]
  onClose: (saved?: boolean) => void
}

interface ObjectMiscPageProps {
  pageId: string
  title: string
  titleZh: string
  baseXPath: string
  steps: PathStep[]
  predefined?: ObjectMiscPredefinedSource[]
  groups: ObjectMiscColumnGroup[]
  actions: ObjectMiscActionKey[]
  exportName: string
  detail?: ComponentType<ObjectMiscDetailProps>
}

export function entryChild(entry: XmlElement, ...path: string[]): XmlElement | null {
  let current: XmlElement | null = entry
  for (const tag of path) {
    current = current?.children.find((child) => child.tag === tag) ?? null
    if (!current) return null
  }
  return current
}

export function entryText(entry: XmlElement, ...path: string[]): string {
  return entryChild(entry, ...path)?.text?.trim() ?? ''
}

export function entryMembers(entry: XmlElement, ...path: string[]): string[] {
  const node = entryChild(entry, ...path)
  return (node?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
}

export function entryAction(entry: XmlElement, tag: string): string {
  const node = entryChild(entry, tag)
  if (!node) return ''
  const direct = node.text?.trim()
  if (direct) return direct
  const child = node.children.find((item) => item.tag !== undefined)
  return child?.tag ?? ''
}

export function entryBool(entry: XmlElement, ...path: string[]): boolean {
  return entryText(entry, ...path) === 'yes'
}

function check(value: boolean): string {
  return value ? '✓' : '—'
}

export function ClassicObjectsMiscPage({
  pageId,
  title,
  titleZh,
  baseXPath,
  steps,
  predefined,
  groups,
  actions,
  exportName,
  detail
}: ObjectMiscPageProps): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [entries, setEntries] = useState<ObjectMiscRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<{ title: string; steps: PathStep[] } | null>(null)
  const [detailEditor, setDetailEditor] = useState<{ row: ObjectMiscRow | null; isNew: boolean; readOnly: boolean } | null>(null)
  const [cloneSource, setCloneSource] = useState<ObjectMiscRow | null>(null)
  const [cloneName, setCloneName] = useState('')
  const [cloning, setCloning] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const flatColumns = useMemo(() => groups.flatMap((group) => group.columns), [groups])
  const reusable = useMemo(() => groups.map((group) => ({
    label: group.label ? (isEnglish ? group.label : group.labelZh || group.label) : undefined,
    columns: group.columns
  })), [groups, isEnglish])

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    const loadSet = async (xpath: string, pathSteps: PathStep[], source: ObjectMiscRow['source'], location: string): Promise<ObjectMiscRow[]> => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath }))
        const node = parseConfigResponse(result.raw, pathSteps)
        return (node?.children ?? [])
          .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((entry) => ({ key: `${source}:${entry.attributes.name ?? ''}`, name: entry.attributes.name ?? '', location, source, entry }))
      } catch (loadError) {
        if (isMissingNodeError(loadError)) return []
        throw loadError
      }
    }
    void (async () => {
      try {
        const custom = await loadSet(baseXPath, steps, 'vsys', vsysName)
        const pre = predefined && predefined.length > 0
          ? (await Promise.all(predefined.map((source) => loadSet(source.xpath, source.steps, 'predefined', 'Predefined')))).flat()
          : []
        if (!cancelled) setEntries([...custom, ...pre])
      } catch (loadError) {
        if (!cancelled) {
          setError(messageOf(loadError))
          setEntries([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
    // pageId/reloadKey identify a load; steps and predefined are static per page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseXPath, pageId, reloadKey, vsysName])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, row.location, ...flatColumns.map((column) => column.value(row, isEnglish))].join(' ').toLowerCase().includes(needle))
  }, [entries, query, flatColumns, isEnglish])

  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const selectedCustom = useMemo(() => selectedRows.filter((row) => row.source === 'vsys'), [selectedRows])
  const selectedCustomOnly = selectedRows.length > 0 && selectedCustom.length === selectedRows.length
  const singleCustom = selectedCustom.length === 1 && selectedRows.length === 1 ? selectedCustom[0] : null

  const openAdd = (): void => {
    if (detail) {
      setDetailEditor({ row: null, isNew: true, readOnly: false })
      return
    }
    setEditor({ title: isEnglish ? `Add ${title}` : `新增${titleZh}`, steps })
  }

  const openEdit = (row: ObjectMiscRow): void => {
    if (detail) {
      setDetailEditor({ row, isNew: false, readOnly: row.source !== 'vsys' })
      return
    }
    if (row.source !== 'vsys') return
    setEditor({ title: isEnglish ? `Edit ${title} — ${row.name}` : `编辑${titleZh} — ${row.name}`, steps: [...steps, { key: 'entry', name: row.name }] })
  }

  const gridGroups = detail
    ? reusable.map((group) => ({
        ...group,
        columns: group.columns.map((column) => column.key === 'name'
          ? {
              ...column,
              render: (row: ObjectMiscRow) => (
                <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{column.value(row, isEnglish)}</button>
              )
            }
          : column)
      }))
    : reusable

  const closeEditor = (): void => {
    setEditor(null)
    reload()
  }

  const entryXPath = useCallback((name: string): string => `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`, [baseXPath])

  const removeSelected = async (): Promise<void> => {
    if (offline || deleting || !selectedCustomOnly || selectedCustom.length === 0) return
    const ok = await confirm({
      title: isEnglish ? `Delete ${title}` : `删除${titleZh}`,
      message: isEnglish ? `Delete ${selectedCustom.length} selected ${title} item(s)?` : `确定删除选中的 ${selectedCustom.length} 项${titleZh}吗？`,
      details: [isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '修改会写入候选配置，提交后生效。'],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    setDeleting(true)
    try {
      for (const row of selectedCustom) await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(row.name) }))
      notify(isEnglish ? `${selectedCustom.length} item(s) deleted (not yet committed).` : `已删除 ${selectedCustom.length} 项（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    } finally {
      setDeleting(false)
    }
  }

  const openClone = (): void => {
    if (!singleCustom) return
    setCloneSource(singleCustom)
    setCloneName(`${singleCustom.name}-copy`)
  }

  const saveClone = async (): Promise<void> => {
    if (!cloneSource || cloning || offline) return
    const name = cloneName.trim()
    if (!name) return
    if (entries.some((row) => row.source === cloneSource.source && row.name.toLowerCase() === name.toLowerCase())) {
      notify(isEnglish ? 'An object with this name already exists.' : '已存在同名对象。', 'error')
      return
    }
    setCloning(true)
    try {
      const copy = cloneElement(cloneSource.entry)
      copy.attributes.name = name
      await unwrap(window.pa.executeRawApi({ action: 'set', xpath: baseXPath, element: serializeElement(copy) }))
      notify(isEnglish ? `Cloned as “${name}” (not yet committed).` : `已克隆为“${name}”（尚未提交）。`, 'success')
      setCloneSource(null)
      setCloneName('')
      setSelectedKeys([])
      reload()
    } catch (cloneError) {
      notify(`${isEnglish ? 'Clone failed: ' : '克隆失败：'}${messageOf(cloneError)}`, 'error')
    } finally {
      setCloning(false)
    }
  }

  const exportCsv = (): void => {
    const header = flatColumns.map((column) => (isEnglish ? column.label : column.labelZh || column.label))
    const lines = rows.map((row) => flatColumns.map((column) => `"${String(column.value(row, isEnglish)).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${exportName}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const actionDefs = [
    actions.includes('add') ? { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openAdd, disabled: offline || loading } : null,
    actions.includes('delete') ? { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void removeSelected(), disabled: offline || deleting || !selectedCustomOnly || selectedCustom.length === 0 } : null,
    actions.includes('clone') ? { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: openClone, disabled: offline || !singleCustom } : null,
    actions.includes('export') ? { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv } : null
  ].filter((item): item is NonNullable<typeof item> => Boolean(item))

  const gridColumns = groups.map((group) => group.columns)

  return (
    <div className={`cwui-page cwui-object-misc cwui-object-misc-${pageId.replace(/[^a-z0-9]+/gi, '-')}`}>
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? `Failed to load ${title}: ` : `${titleZh}读取失败：`}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid
        groups={gridGroups}
        rows={rows}
        rowKey={(row) => row.key}
        selectedKeys={selectedKeys}
        onSelectKeys={setSelectedKeys}
        loading={loading}
        isEnglish={isEnglish}
        showCheckboxes={Boolean(detail) || actions.some((action) => action === 'delete' || action === 'clone')}
        canSelect={() => true}
      />
      {actionDefs.length > 0 ? <CwActionBar actions={actionDefs} /> : null}
      {editor ? (
        <CwDialog
          title={editor.title}
          isEnglish={isEnglish}
          width={1040}
          className="cwui-object-misc-editor"
          onCancel={closeEditor}
          onConfirm={closeEditor}
          footer={<button type="button" className="cwui-btn" onClick={closeEditor}>{isEnglish ? 'Close' : '关闭'}</button>}
        >
          <ConfigSchemaPage
            initialSteps={editor.steps}
            rootLabel={isEnglish ? title : titleZh}
            embedded
            onSaved={() => { setEditor(null); reload() }}
          />
        </CwDialog>
      ) : null}
      {cloneSource ? (
        <CwDialog
          title={isEnglish ? `Clone ${title}` : `克隆${titleZh}`}
          isEnglish={isEnglish}
          width={520}
          onCancel={() => { setCloneSource(null); setCloneName('') }}
          onConfirm={() => void saveClone()}
          confirmDisabled={!cloneName.trim() || cloning}
          confirmLabel={isEnglish ? 'Clone' : '克隆'}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Source' : '源对象'}>
              <input className="cwui-input" value={cloneSource.name} disabled />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'New Name' : '新名称'}>
              <input
                id="cw-object-misc-clone-name"
                className="cwui-input"
                value={cloneName}
                spellCheck={false}
                maxLength={63}
                autoFocus
                onChange={(event) => setCloneName(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void saveClone() } }}
              />
            </CwFormRow>
          </div>
        </CwDialog>
      ) : null}
      {detail && detailEditor ? (() => {
        const DetailComponent = detail
        return (
          <DetailComponent
            row={detailEditor.row}
            isNew={detailEditor.isNew}
            readOnly={detailEditor.readOnly}
            isEnglish={isEnglish}
            baseXPath={baseXPath}
            steps={steps}
            vsysName={vsysName}
            existingNames={entries.map((row) => row.name)}
            onClose={(saved) => {
              setDetailEditor(null)
              if (saved) reload()
            }}
          />
        )
      })() : null}
    </div>
  )
}

function rowName(entry: XmlElement): string {
  return entry.attributes.name ?? ''
}

function yesNo(value: boolean): string {
  return check(value)
}

function typeValue(entry: XmlElement, ...path: string[]): string {
  return entryText(entry, ...path)
}

export function ClassicDevicesPage(): JSX.Element {
  const { language, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[]>(() => [
    { key: 'devices' },
    { key: 'entry', name: OBJECT_MISC_DEVICE_NAME },
    { key: 'vsys' },
    { key: 'entry', name: vsysName },
    { key: 'device-object' }
  ], [vsysName])
  const baseXPath = `/config/devices/entry[@name='${OBJECT_MISC_DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/device-object`
  const groups = useMemo<ObjectMiscColumnGroup[]>(() => [{
    columns: [
      { key: 'name', label: 'NAME', labelZh: '名称', width: 190, value: (row) => row.name },
      { key: 'location', label: 'LOCATION', labelZh: '位置', width: 160, value: (row) => row.location },
      { key: 'category', label: 'CATEGORY', labelZh: '类别', width: 180, value: (row) => entryMembers(row.entry, 'category').join(', ') || '—' },
      { key: 'profile', label: 'PROFILE', labelZh: '配置文件', width: 180, value: (row) => entryMembers(row.entry, 'profile').join(', ') || '—' },
      { key: 'model', label: 'MODEL', labelZh: '型号', width: 160, value: (row) => entryMembers(row.entry, 'model').join(', ') || '—' },
      { key: 'os', label: 'OS VERSION', labelZh: 'OS 版本', width: 150, value: (row) => entryMembers(row.entry, 'os').join(', ') || '—' },
      { key: 'osfamily', label: 'OS FAMILY', labelZh: 'OS 系列', width: 160, value: (row) => entryMembers(row.entry, 'osfamily').join(', ') || '—' },
      { key: 'vendor', label: 'VENDOR', labelZh: '供应商', width: 170, value: (row) => entryMembers(row.entry, 'vendor').join(', ') || '—' }
    ]
  }], [])
  return (
    <ClassicObjectsMiscPage
      pageId="objects/devices"
      title="Device"
      titleZh="设备"
      baseXPath={baseXPath}
      steps={steps}
      groups={groups}
      actions={['add', 'delete', 'clone', 'export']}
      exportName="devices"
      detail={DeviceObjectDetail}
    />
  )
}

/* -------------------------------------------------------------------------- */
/* Device Object detail                                                       */
/* -------------------------------------------------------------------------- */

function assignLeafText(parent: XmlElement, tag: string, value: string): void {
  const trimmed = value.trim()
  if (!trimmed) {
    parent.children = parent.children.filter((child) => child.tag !== tag)
    return
  }
  const existing = parent.children.find((child) => child.tag === tag)
  if (existing) {
    existing.text = trimmed
    existing.children = []
  } else {
    const node = emptyElement(tag)
    node.text = trimmed
    parent.children.push(node)
  }
}

function assignMemberValue(parent: XmlElement, tag: string, value: string): void {
  const trimmed = value.trim()
  parent.children = parent.children.filter((child) => child.tag !== tag)
  if (!trimmed) return
  const node = emptyElement(tag)
  const member = emptyElement('member')
  member.text = trimmed
  node.children.push(member)
  parent.children.push(node)
}

function ensurePath(parent: XmlElement, tags: string[]): XmlElement {
  let current = parent
  for (const tag of tags) {
    let next = current.children.find((child) => child.tag === tag)
    if (!next) {
      next = emptyElement(tag)
      current.children.push(next)
    }
    current = next
  }
  return current
}

function assignNestedText(parent: XmlElement, path: string[], value: string): void {
  const trimmed = value.trim()
  if (path.length === 0) return
  if (!trimmed) {
    const owner = path.length === 1 ? parent : (() => {
      let current: XmlElement | null = parent
      for (const tag of path.slice(0, -1)) {
        current = current?.children.find((child) => child.tag === tag) ?? null
        if (!current) break
      }
      return current
    })()
    if (owner) owner.children = owner.children.filter((child) => child.tag !== path[path.length - 1])
    return
  }
  assignLeafText(ensurePath(parent, path.slice(0, -1)), path[path.length - 1], trimmed)
}

function escapeEntryName(name: string): string {
  return name.replace(/'/g, '&apos;')
}

function detailTitle(isEnglish: boolean, en: string, zh: string): string {
  return isEnglish ? en : zh
}

export interface ObjectMiscDetailFooterProps {
  isEnglish: boolean
  readOnly: boolean
  onClose: (saved?: boolean) => void
}

function DetailCloseFooter({ isEnglish, onClose }: ObjectMiscDetailFooterProps): JSX.Element {
  return (
    <button type="button" className="cwui-btn" onClick={() => onClose(false)}>
      {isEnglish ? 'Close' : '关闭'}
    </button>
  )
}

async function persistObjectEntry(baseXPath: string, row: ObjectMiscRow | null, entry: XmlElement, action: 'set' | 'edit'): Promise<void> {
  const xpath = action === 'set'
    ? baseXPath
    : `${baseXPath}/entry[@name='${escapeEntryName(row?.name ?? entry.attributes.name ?? '')}']`
  await unwrap(window.pa.executeRawApi({ action, xpath, element: serializeElement(entry) }))
}

function deviceDraftFromEntry(entry: XmlElement | null, fallbackName = ''): {
  name: string
  description: string
  confidence: string
  category: string
  profile: string
  vendor: string
  model: string
  os: string
  osfamily: string
} {
  const first = (tag: string): string => entry ? entryMembers(entry, tag)[0] ?? '' : ''
  return {
    name: entry?.attributes.name ?? fallbackName,
    description: entryText(entry as XmlElement, 'description'),
    confidence: entryText(entry as XmlElement, 'confidence-score') || '90',
    category: first('category'),
    profile: first('profile'),
    vendor: first('vendor'),
    model: first('model'),
    os: first('os'),
    osfamily: first('osfamily')
  }
}

export function DeviceObjectDetail({ row, isNew, readOnly, isEnglish, baseXPath, existingNames, onClose }: ObjectMiscDetailProps): JSX.Element {
  const { offline, notify } = useApp()
  const [draft, setDraft] = useState(() => deviceDraftFromEntry(row?.entry ?? null))
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const update = (patch: Partial<ReturnType<typeof deviceDraftFromEntry>>): void => {
    setDraft((current) => ({ ...current, ...patch }))
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (offline || saving || readOnly) return
    const name = draft.name.trim()
    if (!name) { setFormError(isEnglish ? 'Name is required.' : '请输入名称。'); return }
    if (name.length > 31) { setFormError(isEnglish ? 'Name must be at most 31 characters.' : '名称最多 31 个字符。'); return }
    if (existingNames.some((item) => item.toLowerCase() === name.toLowerCase() && (!row || item.toLowerCase() !== row.name.toLowerCase()))) {
      setFormError(isEnglish ? 'A device object with this name already exists.' : '已存在同名设备对象。')
      return
    }
    if (draft.description.trim().length > 255) { setFormError(isEnglish ? 'Description must be at most 255 characters.' : '描述最多 255 个字符。'); return }
    const confidence = Number(draft.confidence)
    if (!Number.isInteger(confidence) || confidence < 70 || confidence > 100) {
      setFormError(isEnglish ? 'Confidence Score must be an integer between 70 and 100.' : '置信度分数必须是 70 到 100 之间的整数。')
      return
    }
    for (const [label, value] of [
      [isEnglish ? 'Category' : '类别', draft.category],
      [isEnglish ? 'Profile' : '配置文件', draft.profile],
      [isEnglish ? 'Vendor' : '供应商', draft.vendor],
      [isEnglish ? 'Model' : '型号', draft.model],
      [isEnglish ? 'OS Version' : 'OS 版本', draft.os],
      [isEnglish ? 'OS Family' : 'OS 系列', draft.osfamily]
    ]) {
      if (value.trim().length > 128) { setFormError(isEnglish ? `${label} must be at most 128 characters.` : `${label}最多 128 个字符。`); return }
    }
    setSaving(true)
    try {
      const entry = row?.entry ? cloneElement(row.entry) : emptyElement('entry')
      entry.attributes.name = name
      assignLeafText(entry, 'description', draft.description)
      assignLeafText(entry, 'confidence-score', draft.confidence)
      assignMemberValue(entry, 'category', draft.category)
      assignMemberValue(entry, 'profile', draft.profile)
      assignMemberValue(entry, 'vendor', draft.vendor)
      assignMemberValue(entry, 'model', draft.model)
      assignMemberValue(entry, 'os', draft.os)
      assignMemberValue(entry, 'osfamily', draft.osfamily)
      await persistObjectEntry(baseXPath, row, entry, isNew ? 'set' : 'edit')
      notify(isEnglish ? `Device object “${name}” saved (not yet committed).` : `设备对象“${name}”已保存（尚未提交）。`, 'success')
      onClose(true)
    } catch (error) {
      setFormError(messageOf(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <CwDialog
      title={detailTitle(isEnglish, 'Device Object', '设备对象')}
      isEnglish={isEnglish}
      width={660}
      className="cwui-object2-dialog cwui-device-object-dialog"
      onCancel={() => onClose(false)}
      onConfirm={() => { if (!readOnly) void save() }}
      confirmDisabled={saving || offline || readOnly || !draft.name.trim()}
      confirmLabel={isEnglish ? 'OK' : '确定'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      footer={readOnly ? <DetailCloseFooter isEnglish={isEnglish} readOnly onClose={onClose} /> : undefined}
    >
      <div className="cwui-form cwui-object2-form">
        <div className="cwui-object2-grid">
          <CwFormRow className="cwui-object2-full" label={isEnglish ? 'Name' : '名称'}>
            <input id="cw-object2-device-name" className={`cwui-input ${formError && !draft.name.trim() ? 'is-invalid' : ''}`} value={draft.name} disabled={!isNew || readOnly} maxLength={31} spellCheck={false} autoComplete="off" onChange={(event) => update({ name: event.target.value })} />
          </CwFormRow>
          <CwFormRow className="cwui-object2-full" label={isEnglish ? 'Description' : '描述'}>
            <input id="cw-object2-device-description" className="cwui-input" value={draft.description} disabled={readOnly} maxLength={255} spellCheck={false} onChange={(event) => update({ description: event.target.value })} />
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Category' : '类别'}>
            <select id="cw-object2-device-category" className="cwui-select" value={draft.category} disabled={readOnly} onChange={(event) => update({ category: event.target.value })}>
              <option value="">{isEnglish ? 'None' : '无'}</option>
              {draft.category ? <option value={draft.category}>{draft.category}</option> : null}
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Profile' : '配置文件'}>
            <select id="cw-object2-device-profile" className="cwui-select" value={draft.profile} disabled={readOnly} onChange={(event) => update({ profile: event.target.value })}>
              <option value="">{isEnglish ? 'None' : '无'}</option>
              {draft.profile ? <option value={draft.profile}>{draft.profile}</option> : null}
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Vendor' : '供应商'}>
            <select id="cw-object2-device-vendor" className="cwui-select" value={draft.vendor} disabled={readOnly} onChange={(event) => update({ vendor: event.target.value })}>
              <option value="">{isEnglish ? 'None' : '无'}</option>
              {draft.vendor ? <option value={draft.vendor}>{draft.vendor}</option> : null}
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Model' : '型号'}>
            <select id="cw-object2-device-model" className="cwui-select" value={draft.model} disabled={readOnly} onChange={(event) => update({ model: event.target.value })}>
              <option value="">{isEnglish ? 'None' : '无'}</option>
              {draft.model ? <option value={draft.model}>{draft.model}</option> : null}
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'OS Version' : 'OS 版本'}>
            <select id="cw-object2-device-os" className="cwui-select" value={draft.os} disabled={readOnly} onChange={(event) => update({ os: event.target.value })}>
              <option value="">{isEnglish ? 'None' : '无'}</option>
              {draft.os ? <option value={draft.os}>{draft.os}</option> : null}
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'OS Family' : 'OS 系列'}>
            <select id="cw-object2-device-osfamily" className="cwui-select" value={draft.osfamily} disabled={readOnly} onChange={(event) => update({ osfamily: event.target.value })}>
              <option value="">{isEnglish ? 'None' : '无'}</option>
              {draft.osfamily ? <option value={draft.osfamily}>{draft.osfamily}</option> : null}
            </select>
          </CwFormRow>
          <CwFormRow label={isEnglish ? 'Confidence Score' : '置信度分数'}>
            <input id="cw-object2-device-confidence" className="cwui-input cwui-object2-confidence" type="number" min={70} max={100} step={1} value={draft.confidence} disabled={readOnly} onChange={(event) => update({ confidence: event.target.value })} />
          </CwFormRow>
        </div>
        {!readOnly ? (
          <div className="cwui-object2-browse-row">
            <button type="button" className="cwui-btn" onClick={() => notify(isEnglish ? 'Browse Devices depends on the IoT Security Device-ID cache and is available from the original Web UI.' : '浏览设备依赖 IoT Security 的 Device-ID 缓存，请在原版 Web UI 中操作。', 'info')}>
              <Search size={13} aria-hidden="true" />{isEnglish ? 'Browse' : '浏览'}
            </button>
          </div>
        ) : null}
        {formError ? <div className="cwui-object2-form-error">{formError}</div> : null}
      </div>
    </CwDialog>
  )
}

/* -------------------------------------------------------------------------- */
/* SD-WAN profile details                                                     */
/* -------------------------------------------------------------------------- */

function sdwanNameRow(name: string, isEnglish: boolean, readOnly: boolean, isNew: boolean, onChange: (value: string) => void): JSX.Element {
  return (
    <CwFormRow label={isEnglish ? 'Name' : '名称'}>
      <input
        id="cw-object2-sdwan-name"
        className="cwui-input"
        value={name}
        disabled={!isNew || readOnly}
        maxLength={31}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
      />
    </CwFormRow>
  )
}

function sdwanDialogFooter(isEnglish: boolean, readOnly: boolean, onClose: ObjectMiscDetailProps['onClose']): JSX.Element | undefined {
  return readOnly ? <DetailCloseFooter isEnglish={isEnglish} readOnly onClose={onClose} /> : undefined
}

async function saveSdwanDetail(
  props: ObjectMiscDetailProps,
  name: string,
  mutate: (entry: XmlElement) => void,
  notify: (message: string, tone?: 'success' | 'error' | 'info') => void
): Promise<boolean> {
  const { row, isNew, isEnglish, baseXPath, existingNames } = props
  const trimmed = name.trim()
  if (!trimmed) throw new Error(isEnglish ? 'Name is required.' : '请输入名称。')
  if (trimmed.length > 31) throw new Error(isEnglish ? 'Name must be at most 31 characters.' : '名称最多 31 个字符。')
  if (existingNames.some((item) => item.toLowerCase() === trimmed.toLowerCase() && (!row || item.toLowerCase() !== row.name.toLowerCase()))) {
    throw new Error(isEnglish ? 'A profile with this name already exists.' : '已存在同名配置文件。')
  }
  const entry = row?.entry ? cloneElement(row.entry) : emptyElement('entry')
  entry.attributes.name = trimmed
  mutate(entry)
  await persistObjectEntry(baseXPath, row, entry, isNew ? 'set' : 'edit')
  notify(isEnglish ? `Profile “${trimmed}” saved (not yet committed).` : `配置文件“${trimmed}”已保存（尚未提交）。`, 'success')
  return true
}

const PATH_METRICS = [
  { key: 'latency', en: 'LATENCY', zh: '延迟', defaultThreshold: '100', unit: 'ms' },
  { key: 'jitter', en: 'JITTER', zh: '抖动', defaultThreshold: '100', unit: 'ms' },
  { key: 'pkt-loss', en: 'PACKET LOSS', zh: '丢包', defaultThreshold: '1', unit: '%' }
] as const

type PathMetricKey = typeof PATH_METRICS[number]['key']

function pathDraftFromEntry(entry: XmlElement | null): Record<PathMetricKey, { threshold: string; sensitivity: string }> {
  const out = {} as Record<PathMetricKey, { threshold: string; sensitivity: string }>
  for (const metric of PATH_METRICS) {
    out[metric.key] = {
      threshold: entry ? entryText(entry, 'metric', metric.key, 'threshold') || metric.defaultThreshold : metric.defaultThreshold,
      sensitivity: entry ? entryText(entry, 'metric', metric.key, 'sensitivity') || 'medium' : 'medium'
    }
  }
  return out
}

export function SdwanPathQualityDetail({ row, isNew, readOnly, isEnglish, baseXPath, existingNames, onClose }: ObjectMiscDetailProps): JSX.Element {
  const { offline, notify } = useApp()
  const [name, setName] = useState(row?.name ?? '')
  const [draft, setDraft] = useState(() => pathDraftFromEntry(row?.entry ?? null))
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const updateMetric = (key: PathMetricKey, patch: Partial<{ threshold: string; sensitivity: string }>): void => {
    setDraft((current) => ({ ...current, [key]: { ...current[key], ...patch } }))
    setFormError('')
  }
  const save = async (): Promise<void> => {
    if (offline || saving || readOnly) return
    const limits: Record<PathMetricKey, [number, number]> = { latency: [10, 3000], jitter: [10, 2000], 'pkt-loss': [1, 100] }
    for (const metric of PATH_METRICS) {
      const value = Number(draft[metric.key].threshold)
      const [min, max] = limits[metric.key]
      if (!Number.isInteger(value) || value < min || value > max) {
        setFormError(isEnglish ? `${metric.en} threshold must be an integer from ${min} to ${max}.` : `${metric.zh}阈值必须是 ${min}–${max} 的整数。`)
        return
      }
    }
    setSaving(true)
    try {
      await saveSdwanDetail({ row, isNew, readOnly, isEnglish, baseXPath, existingNames, steps: [], vsysName: '', onClose }, name, (entry) => {
        for (const metric of PATH_METRICS) {
          assignNestedText(entry, ['metric', metric.key, 'threshold'], draft[metric.key].threshold)
          assignNestedText(entry, ['metric', metric.key, 'sensitivity'], draft[metric.key].sensitivity)
        }
      }, notify)
      onClose(true)
    } catch (error) {
      setFormError(messageOf(error))
    } finally {
      setSaving(false)
    }
  }
  const disabled = readOnly
  return (
    <CwDialog
      title={detailTitle(isEnglish, 'Path Quality Profile', '路径质量配置文件')}
      isEnglish={isEnglish}
      width={760}
      className="cwui-object2-dialog cwui-sdwan-detail-dialog"
      onCancel={() => onClose(false)}
      onConfirm={() => { if (!readOnly) void save() }}
      confirmDisabled={saving || offline || readOnly}
      confirmLabel={isEnglish ? 'OK' : '确定'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      footer={sdwanDialogFooter(isEnglish, readOnly, onClose)}
    >
      <div className="cwui-form cwui-object2-form">
        {sdwanNameRow(name, isEnglish, readOnly, isNew, (value) => { setName(value); setFormError('') })}
        <table className="cwui-object2-property-grid">
          <thead>
            <tr>
              <th />
              {PATH_METRICS.map((metric) => <th key={metric.key}>{isEnglish ? metric.en : metric.zh}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>{isEnglish ? 'Sensitivity' : '灵敏度'}</th>
              {PATH_METRICS.map((metric) => (
                <td key={metric.key}>
                  <select
                    id={`cw-object2-path-${metric.key}-sensitivity`}
                    className="cwui-select"
                    value={draft[metric.key].sensitivity}
                    disabled={disabled}
                    onChange={(event) => updateMetric(metric.key, { sensitivity: event.target.value })}
                  >
                    <option value="low">{isEnglish ? 'low' : '低'}</option>
                    <option value="medium">{isEnglish ? 'medium' : '中'}</option>
                    <option value="high">{isEnglish ? 'high' : '高'}</option>
                  </select>
                </td>
              ))}
            </tr>
            <tr>
              <th>{isEnglish ? 'Threshold' : '阈值'}</th>
              {PATH_METRICS.map((metric) => (
                <td key={metric.key}>
                  <div className="cwui-object2-unit-input">
                    <input
                      id={`cw-object2-path-${metric.key}-threshold`}
                      className="cwui-input"
                      type="number"
                      min={metric.key === 'pkt-loss' ? 1 : 10}
                      max={metric.key === 'jitter' ? 2000 : metric.key === 'latency' ? 3000 : 100}
                      step={1}
                      value={draft[metric.key].threshold}
                      disabled={disabled}
                      onChange={(event) => updateMetric(metric.key, { threshold: event.target.value })}
                    />
                    <span>{metric.unit}</span>
                  </div>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
        {formError ? <div className="cwui-object2-form-error">{formError}</div> : null}
      </div>
    </CwDialog>
  )
}

type SdwanIpRow = { key: string; name: string; probe: string }

type SaasDraft = {
  mode: 'adaptive' | 'static-ip' | 'http-https'
  staticType: 'ip-address' | 'fqdn'
  ips: SdwanIpRow[]
  fqdnName: string
  fqdnProbe: string
  monitoredUrl: string
  httpProbe: string
}

function sdwanIpKey(): string {
  return `sdwan-ip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function saasDraftFromEntry(entry: XmlElement | null): SaasDraft {
  const monitor = entry ? entryChild(entry, 'monitor-mode') : null
  const choice = entry ? entryChild(monitor as XmlElement, 'choice') : null
  const modeNode = ['adaptive', 'static-ip', 'http-https'].find((tag) => entryChild(choice as XmlElement, tag))
  const mode = (modeNode ?? 'adaptive') as SaasDraft['mode']
  const staticNode = entryChild(choice as XmlElement, 'static-ip')
  const staticChoice = entryChild(staticNode as XmlElement, 'choice')
  const below = entryChild(staticChoice as XmlElement, 'ip-address') ? 'ip-address' : entryChild(staticChoice as XmlElement, 'fqdn') ? 'fqdn' : 'ip-address'
  const ipNode = entryChild(staticChoice as XmlElement, 'ip-address')
  const ips: SdwanIpRow[] = (ipNode?.children ?? []).filter((child) => child.tag === 'entry').map((item) => ({ key: sdwanIpKey(), name: item.attributes.name ?? '', probe: entryText(item, 'probe-interval') || '3' }))
  if (ips.length === 0) ips.push({ key: sdwanIpKey(), name: '', probe: '3' })
  const fqdn = entryChild(staticChoice as XmlElement, 'fqdn')
  const http = entryChild(choice as XmlElement, 'http-https')
  return {
    mode,
    staticType: below as SaasDraft['staticType'],
    ips,
    fqdnName: entryText(fqdn as XmlElement, 'fqdn-name'),
    fqdnProbe: entryText(fqdn as XmlElement, 'probe-interval') || '3',
    monitoredUrl: entryText(http as XmlElement, 'monitored-url'),
    httpProbe: entryText(http as XmlElement, 'probe-interval') || '3'
  }
}

export function SdwanSaasQualityDetail({ row, isNew, readOnly, isEnglish, baseXPath, existingNames, onClose }: ObjectMiscDetailProps): JSX.Element {
  const { offline, notify } = useApp()
  const [name, setName] = useState(row?.name ?? '')
  const [draft, setDraft] = useState(() => saasDraftFromEntry(row?.entry ?? null))
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const update = (patch: Partial<SaasDraft>): void => { setDraft((current) => ({ ...current, ...patch })); setFormError('') }
  const updateIp = (key: string, patch: Partial<SdwanIpRow>): void => { update({ ips: draft.ips.map((item) => item.key === key ? { ...item, ...patch } : item) }) }
  const addIp = (): void => { if (draft.ips.length >= 4) return; update({ ips: [...draft.ips, { key: sdwanIpKey(), name: '', probe: '3' }] }) }
  const removeIp = (key: string): void => { if (draft.ips.length <= 1) return; update({ ips: draft.ips.filter((item) => item.key !== key) }) }
  const save = async (): Promise<void> => {
    if (offline || saving || readOnly) return
    const fail = (message: string): never => { setFormError(message); throw new Error(message) }
    try {
      if (draft.mode === 'static-ip' && draft.staticType === 'ip-address') {
        if (draft.ips.some((rowIp) => !rowIp.name.trim())) fail(isEnglish ? 'IP Address is required for each row.' : '每一行都需要填写 IP 地址。')
        for (const rowIp of draft.ips) {
          const probe = Number(rowIp.probe)
          if (!Number.isInteger(probe) || probe < 1 || probe > 60) fail(isEnglish ? 'Probe Interval must be an integer from 1 to 60.' : '探测间隔必须是 1–60 的整数。')
        }
      }
      if (draft.mode === 'static-ip' && draft.staticType === 'fqdn') {
        if (!draft.fqdnName.trim() || !/^[a-zA-Z0-9._-]+$/.test(draft.fqdnName.trim())) fail(isEnglish ? 'Enter a valid FQDN.' : '请输入有效的 FQDN。')
        const probe = Number(draft.fqdnProbe)
        if (!Number.isInteger(probe) || probe < 1 || probe > 60) fail(isEnglish ? 'Probe Interval must be an integer from 1 to 60.' : '探测间隔必须是 1–60 的整数。')
      }
      if (draft.mode === 'http-https') {
        if (!/^https?:\/\/.+/.test(draft.monitoredUrl.trim()) || draft.monitoredUrl.trim().length > 255) fail(isEnglish ? 'Monitored URL must start with http:// or https:// and be at most 255 characters.' : '监控 URL 必须以 http:// 或 https:// 开头且不超过 255 个字符。')
        const probe = Number(draft.httpProbe)
        if (!Number.isInteger(probe) || probe < 3 || probe > 60) fail(isEnglish ? 'Probe Interval must be an integer from 3 to 60.' : '探测间隔必须是 3–60 的整数。')
      }
      setSaving(true)
      await saveSdwanDetail({ row, isNew, readOnly, isEnglish, baseXPath, existingNames, steps: [], vsysName: '', onClose }, name, (entry) => {
        const monitor = ensurePath(entry, ['monitor-mode'])
        const choice = ensurePath(monitor, ['choice'])
        choice.children = choice.children.filter((child) => !['adaptive', 'static-ip', 'http-https'].includes(child.tag))
        if (draft.mode === 'adaptive') {
          choice.children.push(emptyElement('adaptive'))
        } else if (draft.mode === 'static-ip') {
          const staticNode = ensurePath(choice, ['static-ip'])
          const staticChoice = ensurePath(staticNode, ['choice'])
          staticChoice.children = staticChoice.children.filter((child) => !['ip-address', 'fqdn'].includes(child.tag))
          if (draft.staticType === 'ip-address') {
            const ipNode = emptyElement('ip-address')
            for (const rowIp of draft.ips) {
              const item = emptyElement('entry', { name: rowIp.name.trim() })
              assignLeafText(item, 'probe-interval', rowIp.probe)
              ipNode.children.push(item)
            }
            staticChoice.children.push(ipNode)
          } else {
            const fqdn = emptyElement('fqdn')
            assignLeafText(fqdn, 'fqdn-name', draft.fqdnName)
            assignLeafText(fqdn, 'probe-interval', draft.fqdnProbe)
            staticChoice.children.push(fqdn)
          }
        } else {
          const http = ensurePath(choice, ['http-https'])
          assignLeafText(http, 'monitored-url', draft.monitoredUrl)
          assignLeafText(http, 'probe-interval', draft.httpProbe)
        }
      }, notify)
      onClose(true)
    } catch (error) {
      if (error instanceof Error && error.message === formError) return
      setFormError(messageOf(error))
    } finally {
      setSaving(false)
    }
  }
  return (
    <CwDialog
      title={detailTitle(isEnglish, 'SaaS Quality Profile', 'SaaS 质量配置文件')}
      isEnglish={isEnglish}
      width={700}
      className="cwui-object2-dialog cwui-sdwan-detail-dialog"
      onCancel={() => onClose(false)}
      onConfirm={() => { if (!readOnly) void save() }}
      confirmDisabled={saving || offline || readOnly}
      confirmLabel={isEnglish ? 'OK' : '确定'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      footer={sdwanDialogFooter(isEnglish, readOnly, onClose)}
    >
      <div className="cwui-form cwui-object2-form">
        {sdwanNameRow(name, isEnglish, readOnly, isNew, (value) => { setName(value); setFormError('') })}
        <CwFormRow label={isEnglish ? 'Monitor Mode' : '监控模式'}>
          <select id="cw-object2-saas-mode" className="cwui-select" value={draft.mode} disabled={readOnly} onChange={(event) => update({ mode: event.target.value as SaasDraft['mode'] })}>
            <option value="adaptive">{isEnglish ? 'Adaptive' : '自适应'}</option>
            <option value="static-ip">{isEnglish ? 'Static IP' : '静态 IP'}</option>
            <option value="http-https">HTTP/HTTPS</option>
          </select>
        </CwFormRow>
        {draft.mode === 'adaptive' ? (
          <div className="cwui-object2-note">{isEnglish ? 'Derive SaaS application quality through adaptive algorithms. No health-check overhead on the link.' : '通过自适应算法评估 SaaS 应用质量，不在链路上产生健康检查开销。'}</div>
        ) : null}
        {draft.mode === 'static-ip' ? (
          <>
            <CwFormRow label={isEnglish ? 'Address Type' : '地址类型'}>
              <select id="cw-object2-saas-address-type" className="cwui-select" value={draft.staticType} disabled={readOnly} onChange={(event) => update({ staticType: event.target.value as SaasDraft['staticType'] })}>
                <option value="ip-address">{isEnglish ? 'IP Address' : 'IP 地址'}</option>
                <option value="fqdn">FQDN</option>
              </select>
            </CwFormRow>
            {draft.staticType === 'ip-address' ? (
              <>
                <div className="cwui-object2-table-wrap">
                  <table className="cwui-object2-table">
                    <thead><tr><th>{isEnglish ? 'IP ADDRESS' : 'IP 地址'}</th><th>{isEnglish ? 'PROBE INTERVAL (SEC)' : '探测间隔（秒）'}</th><th /></tr></thead>
                    <tbody>
                      {draft.ips.map((rowIp, index) => (
                        <tr key={rowIp.key}>
                          <td><input className="cwui-input" disabled={readOnly} value={rowIp.name} aria-label={isEnglish ? `IP address ${index + 1}` : `IP 地址 ${index + 1}`} onChange={(event) => updateIp(rowIp.key, { name: event.target.value })} /></td>
                          <td><input className="cwui-input" disabled={readOnly} type="number" min={1} max={60} value={rowIp.probe} aria-label={isEnglish ? `Probe interval ${index + 1}` : `探测间隔 ${index + 1}`} onChange={(event) => updateIp(rowIp.key, { probe: event.target.value })} /></td>
                          <td><button type="button" className="cwui-icon-btn" disabled={readOnly || draft.ips.length <= 1} title={isEnglish ? 'Remove' : '移除'} onClick={() => removeIp(rowIp.key)}><CircleMinus size={13} /></button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!readOnly ? <div><button type="button" className="cwui-btn" disabled={draft.ips.length >= 4} onClick={addIp}><CirclePlus size={13} aria-hidden="true" />{isEnglish ? 'Add IP Address' : '添加 IP 地址'}</button></div> : null}
              </>
            ) : (
              <>
                <CwFormRow label="FQDN">
                  <input id="cw-object2-saas-fqdn" className="cwui-input" disabled={readOnly} value={draft.fqdnName} maxLength={255} spellCheck={false} onChange={(event) => update({ fqdnName: event.target.value })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Probe Interval (sec)' : '探测间隔（秒）'}>
                  <input id="cw-object2-saas-fqdn-probe" className="cwui-input" disabled={readOnly} type="number" min={1} max={60} value={draft.fqdnProbe} onChange={(event) => update({ fqdnProbe: event.target.value })} />
                </CwFormRow>
              </>
            )}
          </>
        ) : null}
        {draft.mode === 'http-https' ? (
          <>
            <CwFormRow label={isEnglish ? 'Monitored URL' : '监控 URL'}>
              <input id="cw-object2-saas-url" className="cwui-input" disabled={readOnly} value={draft.monitoredUrl} maxLength={255} spellCheck={false} placeholder="https://www.paloaltonetworks.com" onChange={(event) => update({ monitoredUrl: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Probe Interval (sec)' : '探测间隔（秒）'}>
              <input id="cw-object2-saas-http-probe" className="cwui-input" disabled={readOnly} type="number" min={3} max={60} value={draft.httpProbe} onChange={(event) => update({ httpProbe: event.target.value })} />
            </CwFormRow>
          </>
        ) : null}
        {formError ? <div className="cwui-object2-form-error">{formError}</div> : null}
      </div>
    </CwDialog>
  )
}

type TrafficDraftRow = { key: string; name: string; weight: string }
type TrafficDraft = { distribution: string; rows: TrafficDraftRow[] }

function trafficDraftFromEntry(entry: XmlElement | null): TrafficDraft {
  const rows: TrafficDraftRow[] = (entryChild(entry as XmlElement, 'link-tags')?.children ?? [])
    .filter((child) => child.tag === 'entry')
    .map((item) => ({ key: `sdwan-link-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name: item.attributes.name ?? '', weight: entryText(item, 'weight') || '0' }))
  return { distribution: entry ? entryText(entry, 'traffic-distribution') || 'Best Available Path' : 'Best Available Path', rows }
}

export function SdwanTrafficDistributionDetail({ row, isNew, readOnly, isEnglish, baseXPath, existingNames, onClose }: ObjectMiscDetailProps): JSX.Element {
  const { offline, notify } = useApp()
  const [name, setName] = useState(row?.name ?? '')
  const [draft, setDraft] = useState(() => trafficDraftFromEntry(row?.entry ?? null))
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const weighted = draft.distribution === 'Weighted Session Distribution'
  const update = (patch: Partial<TrafficDraft>): void => { setDraft((current) => ({ ...current, ...patch })); setFormError('') }
  const updateRow = (key: string, patch: Partial<TrafficDraftRow>): void => { update({ rows: draft.rows.map((item) => item.key === key ? { ...item, ...patch } : item) }) }
  const addRow = (): void => { if (draft.rows.length >= 9) return; update({ rows: [...draft.rows, { key: `sdwan-link-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name: '', weight: '0' }] }) }
  const removeRow = (key: string): void => update({ rows: draft.rows.filter((item) => item.key !== key) })
  const save = async (): Promise<void> => {
    if (offline || saving || readOnly) return
    const seen = new Set<string>()
    for (const link of draft.rows) {
      const key = link.name.trim()
      if (!key) { setFormError(isEnglish ? 'Link Tag Name is required for each row.' : '每一行都需要填写链路标签名称。'); return }
      if (key.length > 255) { setFormError(isEnglish ? 'Link Tag Name must be at most 255 characters.' : '链路标签名称最多 255 个字符。'); return }
      if (seen.has(key.toLowerCase())) { setFormError(isEnglish ? 'Link Tag Names must be unique.' : '链路标签名称不能重复。'); return }
      seen.add(key.toLowerCase())
      if (weighted) {
        const weight = Number(link.weight)
        if (!Number.isInteger(weight) || weight < 0 || weight > 100) { setFormError(isEnglish ? 'Weight must be an integer from 0 to 100.' : '权重必须是 0–100 的整数。'); return }
      }
    }
    setSaving(true)
    try {
      await saveSdwanDetail({ row, isNew, readOnly, isEnglish, baseXPath, existingNames, steps: [], vsysName: '', onClose }, name, (entry) => {
        assignLeafText(entry, 'traffic-distribution', draft.distribution)
        entry.children = entry.children.filter((child) => child.tag !== 'link-tags')
        if (draft.rows.length > 0) {
          const linkTags = emptyElement('link-tags')
          for (const link of draft.rows) {
            const item = emptyElement('entry', { name: link.name.trim() })
            if (weighted) assignLeafText(item, 'weight', link.weight)
            linkTags.children.push(item)
          }
          entry.children.push(linkTags)
        }
      }, notify)
      onClose(true)
    } catch (error) {
      setFormError(messageOf(error))
    } finally {
      setSaving(false)
    }
  }
  return (
    <CwDialog
      title={detailTitle(isEnglish, 'Traffic Distribution Profile', '流量分发配置文件')}
      isEnglish={isEnglish}
      width={720}
      className="cwui-object2-dialog cwui-sdwan-detail-dialog"
      onCancel={() => onClose(false)}
      onConfirm={() => { if (!readOnly) void save() }}
      confirmDisabled={saving || offline || readOnly}
      confirmLabel={isEnglish ? 'OK' : '确定'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      footer={sdwanDialogFooter(isEnglish, readOnly, onClose)}
    >
      <div className="cwui-form cwui-object2-form">
        {sdwanNameRow(name, isEnglish, readOnly, isNew, (value) => { setName(value); setFormError('') })}
        <CwFormRow label={isEnglish ? 'Traffic Distribution' : '流量分发'}>
          <select id="cw-object2-dist-mode" className="cwui-select" value={draft.distribution} disabled={readOnly} onChange={(event) => update({ distribution: event.target.value })}>
            <option value="Best Available Path">{isEnglish ? 'Best Available Path' : '最佳可用路径'}</option>
            <option value="Top Down Priority">{isEnglish ? 'Top Down Priority' : '自上而下优先级'}</option>
            <option value="Weighted Session Distribution">{isEnglish ? 'Weighted Session Distribution' : '加权会话分发'}</option>
          </select>
        </CwFormRow>
        <div className="cwui-object2-table-wrap">
          <table className="cwui-object2-table">
            <thead><tr><th>{isEnglish ? 'LINK TAG' : '链路标签'}</th>{weighted ? <th>{isEnglish ? 'WEIGHT (%)' : '权重（%）'}</th> : null}<th /></tr></thead>
            <tbody>
              {draft.rows.length === 0 ? <tr><td colSpan={weighted ? 3 : 2} className="cwui-object2-empty">{isEnglish ? 'No link tags.' : '尚未配置链路标签。'}</td></tr> : draft.rows.map((link, index) => (
                <tr key={link.key}>
                  <td><input className="cwui-input" disabled={readOnly} value={link.name} aria-label={isEnglish ? `Link tag ${index + 1}` : `链路标签 ${index + 1}`} onChange={(event) => updateRow(link.key, { name: event.target.value })} /></td>
                  {weighted ? <td><input className="cwui-input" disabled={readOnly} type="number" min={0} max={100} value={link.weight} aria-label={isEnglish ? `Weight ${index + 1}` : `权重 ${index + 1}`} onChange={(event) => updateRow(link.key, { weight: event.target.value })} /></td> : null}
                  <td><button type="button" className="cwui-icon-btn" disabled={readOnly} title={isEnglish ? 'Remove' : '移除'} onClick={() => removeRow(link.key)}><CircleMinus size={13} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!readOnly ? <div><button type="button" className="cwui-btn" disabled={draft.rows.length >= 9} onClick={addRow}><CirclePlus size={13} aria-hidden="true" />{isEnglish ? 'Add Link Tag' : '添加链路标签'}</button></div> : null}
        {formError ? <div className="cwui-object2-form-error">{formError}</div> : null}
      </div>
    </CwDialog>
  )
}

type ErrorCorrectionDraft = {
  activationThreshold: string
  mode: 'forward-error-correction' | 'packet-duplication'
  ratio: string
  fecRecovery: string
  pdRecovery: string
}

function errorCorrectionDraftFromEntry(entry: XmlElement | null): ErrorCorrectionDraft {
  const modeChoice = entry ? entryChild(entry, 'mode', 'choice') : null
  const mode = entryChild(modeChoice as XmlElement, 'packet-duplication') ? 'packet-duplication' : 'forward-error-correction'
  return {
    activationThreshold: entry ? entryText(entry, 'activation-threshold') || '2' : '2',
    mode,
    ratio: entry ? entryText(entry, 'mode', 'choice', 'forward-error-correction', 'ratio') || '10% (20:2)' : '10% (20:2)',
    fecRecovery: entry ? entryText(entry, 'mode', 'choice', 'forward-error-correction', 'recovery-duration') || '1000' : '1000',
    pdRecovery: entry ? entryText(entry, 'mode', 'choice', 'packet-duplication', 'recovery-duration-pd') || '1000' : '1000'
  }
}

const FEC_RATIOS = ['10% (20:2)', '20% (20:4)', '30% (20:6)', '40% (20:8)', '50% (20:10)']

export function SdwanErrorCorrectionDetail({ row, isNew, readOnly, isEnglish, baseXPath, existingNames, onClose }: ObjectMiscDetailProps): JSX.Element {
  const { offline, notify } = useApp()
  const [name, setName] = useState(row?.name ?? '')
  const [draft, setDraft] = useState(() => errorCorrectionDraftFromEntry(row?.entry ?? null))
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const update = (patch: Partial<ErrorCorrectionDraft>): void => { setDraft((current) => ({ ...current, ...patch })); setFormError('') }
  const save = async (): Promise<void> => {
    if (offline || saving || readOnly) return
    const activation = Number(draft.activationThreshold)
    if (!Number.isInteger(activation) || activation < 1 || activation > 99) { setFormError(isEnglish ? 'Activation Threshold must be an integer from 1 to 99.' : '激活阈值必须是 1–99 的整数。'); return }
    const recovery = Number(draft.mode === 'forward-error-correction' ? draft.fecRecovery : draft.pdRecovery)
    if (!Number.isInteger(recovery) || recovery < 1 || recovery > 5000) { setFormError(isEnglish ? 'Recovery Duration must be an integer from 1 to 5000 ms.' : '恢复时长必须是 1–5000 毫秒的整数。'); return }
    setSaving(true)
    try {
      await saveSdwanDetail({ row, isNew, readOnly, isEnglish, baseXPath, existingNames, steps: [], vsysName: '', onClose }, name, (entry) => {
        assignLeafText(entry, 'activation-threshold', draft.activationThreshold)
        const modeChoice = ensurePath(entry, ['mode', 'choice'])
        modeChoice.children = modeChoice.children.filter((child) => !['forward-error-correction', 'packet-duplication'].includes(child.tag))
        if (draft.mode === 'forward-error-correction') {
          const fec = ensurePath(modeChoice, ['forward-error-correction'])
          assignLeafText(fec, 'ratio', draft.ratio)
          assignLeafText(fec, 'recovery-duration', draft.fecRecovery)
        } else {
          const pd = ensurePath(modeChoice, ['packet-duplication'])
          assignLeafText(pd, 'recovery-duration-pd', draft.pdRecovery)
        }
      }, notify)
      onClose(true)
    } catch (error) {
      setFormError(messageOf(error))
    } finally {
      setSaving(false)
    }
  }
  return (
    <CwDialog
      title={detailTitle(isEnglish, 'Error Correction Profile', '纠错配置文件')}
      isEnglish={isEnglish}
      width={700}
      className="cwui-object2-dialog cwui-sdwan-detail-dialog"
      onCancel={() => onClose(false)}
      onConfirm={() => { if (!readOnly) void save() }}
      confirmDisabled={saving || offline || readOnly}
      confirmLabel={isEnglish ? 'OK' : '确定'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      footer={sdwanDialogFooter(isEnglish, readOnly, onClose)}
    >
      <div className="cwui-form cwui-object2-form">
        {sdwanNameRow(name, isEnglish, readOnly, isNew, (value) => { setName(value); setFormError('') })}
        <CwFormRow label={isEnglish ? 'Activation Threshold (%)' : '激活阈值（%）'}>
          <input id="cw-object2-error-activation" className="cwui-input" disabled={readOnly} type="number" min={1} max={99} value={draft.activationThreshold} onChange={(event) => update({ activationThreshold: event.target.value })} />
        </CwFormRow>
        <CwFormRow label={isEnglish ? 'Mode' : '模式'}>
          <select id="cw-object2-error-mode" className="cwui-select" value={draft.mode} disabled={readOnly} onChange={(event) => update({ mode: event.target.value as ErrorCorrectionDraft['mode'] })}>
            <option value="forward-error-correction">{isEnglish ? 'Forward Error Correction' : '前向纠错'}</option>
            <option value="packet-duplication">{isEnglish ? 'Packet Duplication' : '数据包复制'}</option>
          </select>
        </CwFormRow>
        {draft.mode === 'forward-error-correction' ? (
          <>
            <CwFormRow label={isEnglish ? 'Packet Loss Correction Ratio' : '丢包纠错比例'}>
              <select id="cw-object2-error-ratio" className="cwui-select" value={draft.ratio} disabled={readOnly} onChange={(event) => update({ ratio: event.target.value })}>
                {FEC_RATIOS.map((ratio) => <option key={ratio} value={ratio}>{ratio}</option>)}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Recovery Duration (ms)' : '恢复时长（毫秒）'}>
              <input id="cw-object2-error-fec-recovery" className="cwui-input" disabled={readOnly} type="number" min={1} max={5000} value={draft.fecRecovery} onChange={(event) => update({ fecRecovery: event.target.value })} />
            </CwFormRow>
          </>
        ) : (
          <CwFormRow label={isEnglish ? 'Recovery Duration (ms)' : '恢复时长（毫秒）'}>
            <input id="cw-object2-error-pd-recovery" className="cwui-input" disabled={readOnly} type="number" min={1} max={5000} value={draft.pdRecovery} onChange={(event) => update({ pdRecovery: event.target.value })} />
          </CwFormRow>
        )}
        {formError ? <div className="cwui-object2-form-error">{formError}</div> : null}
      </div>
    </CwDialog>
  )
}
