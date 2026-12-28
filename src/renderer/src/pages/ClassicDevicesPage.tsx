import type { JSX, ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Copy, FileDown } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, isMissingNodeError, parseConfigResponse, serializeElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import { ConfigSchemaPage } from './ConfigSchemaPage'
import './classic/cwui.css'
import './ClassicObjectsMisc.css'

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
  exportName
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
    setEditor({ title: isEnglish ? `Add ${title}` : `新增${titleZh}`, steps })
  }

  const openEdit = (row: ObjectMiscRow): void => {
    if (row.source !== 'vsys') return
    setEditor({ title: isEnglish ? `Edit ${title} — ${row.name}` : `编辑${titleZh} — ${row.name}`, steps: [...steps, { key: 'entry', name: row.name }] })
  }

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
        groups={reusable}
        rows={rows}
        rowKey={(row) => row.key}
        selectedKeys={selectedKeys}
        onSelectKeys={setSelectedKeys}
        loading={loading}
        isEnglish={isEnglish}
        showCheckboxes={actions.some((action) => action === 'delete' || action === 'clone')}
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
    />
  )
}
