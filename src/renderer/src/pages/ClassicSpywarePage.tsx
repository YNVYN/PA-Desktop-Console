import type { JSX, ReactNode } from 'react'
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Copy, FileDown } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { cloneElement, emptyElement, isMissingNodeError, parseConfigResponse, serializeElement } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import {
  OBJECT_MISC_DEVICE_NAME,
  entryAction,
  entryChild,
  entryText,
  type ObjectMiscActionKey,
  type ObjectMiscColumn,
  type ObjectMiscColumnGroup,
  type ObjectMiscPredefinedSource,
  type ObjectMiscRow
} from './ClassicDevicesPage'
import './classic/cwui.css'
import './ClassicObjectsMisc.css'

export interface ObjectMiscDetailEditorContext {
  mode: 'add' | 'edit'
  row: ObjectMiscRow | null
  rows: ObjectMiscRow[]
  isEnglish: boolean
  baseXPath: string
  steps: PathStep[]
  vsysName: string
  onClose: () => void
  onSaved: () => void
}

interface ObjectMiscDetailPageProps {
  pageId: string
  title: string
  titleZh: string
  baseXPath: string
  steps: PathStep[]
  predefined?: ObjectMiscPredefinedSource[]
  groups: ObjectMiscColumnGroup[]
  actions: ObjectMiscActionKey[]
  exportName: string
  renderEditor: (context: ObjectMiscDetailEditorContext) => ReactNode
}

export function removeChildNode(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

export function ensureChildNode(parent: XmlElement, tag: string): XmlElement {
  const existing = parent.children.find((child) => child.tag === tag)
  if (existing) return existing
  const node = emptyElement(tag)
  parent.children.push(node)
  return node
}

export function setChildText(parent: XmlElement, tag: string, value: string): void {
  const trimmed = value.trim()
  removeChildNode(parent, tag)
  if (!trimmed) return
  const node = emptyElement(tag)
  node.text = trimmed
  parent.children.push(node)
}

export function setChildBoolean(parent: XmlElement, tag: string, value: boolean): void {
  setChildText(parent, tag, value ? 'yes' : 'no')
}

export function setChildMembers(parent: XmlElement, tag: string, values: string[]): void {
  removeChildNode(parent, tag)
  const clean = values.map((value) => value.trim()).filter(Boolean)
  if (clean.length === 0) return
  const node = emptyElement(tag)
  node.children = clean.map((value) => {
    const member = emptyElement('member')
    member.text = value
    return member
  })
  parent.children.push(node)
}

export function readChildMembers(parent: XmlElement, tag: string): string[] {
  return (entryChild(parent, tag)?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function check(value: boolean): string {
  return value ? '✓' : '—'
}

export function ObjectMiscDetailPage({
  pageId,
  title,
  titleZh,
  baseXPath,
  steps,
  predefined,
  groups,
  actions,
  exportName,
  renderEditor
}: ObjectMiscDetailPageProps): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const [entries, setEntries] = useState<ObjectMiscRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<{ mode: 'add' | 'edit'; row: ObjectMiscRow | null } | null>(null)
  const [cloneSource, setCloneSource] = useState<ObjectMiscRow | null>(null)
  const [cloneName, setCloneName] = useState('')
  const [cloning, setCloning] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const flatColumns = useMemo(() => groups.flatMap((group) => group.columns), [groups])

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  const entryXPath = useCallback(
    (name: string): string => `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`,
    [baseXPath]
  )

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    const loadSet = async (
      xpath: string,
      pathSteps: PathStep[],
      source: ObjectMiscRow['source'],
      location: string
    ): Promise<ObjectMiscRow[]> => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath }))
        const node = parseConfigResponse(result.raw, pathSteps)
        return (node?.children ?? [])
          .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((entry) => ({
            key: `${source}:${entry.attributes.name ?? ''}`,
            name: entry.attributes.name ?? '',
            location,
            source,
            entry
          }))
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
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseXPath, pageId, reloadKey, vsysName])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) =>
      [row.name, row.location, ...flatColumns.map((column) => column.value(row, isEnglish))].join(' ').toLowerCase().includes(needle)
    )
  }, [entries, query, flatColumns, isEnglish])

  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])
  const selectedCustom = useMemo(() => selectedRows.filter((row) => row.source === 'vsys'), [selectedRows])
  const selectedCustomOnly = selectedRows.length > 0 && selectedCustom.length === selectedRows.length
  const singleCustom = selectedCustom.length === 1 && selectedRows.length === 1 ? selectedCustom[0] : null

  const openEdit = useCallback((row: ObjectMiscRow): void => {
    if (row.source !== 'vsys') return
    setEditor({ mode: 'edit', row })
  }, [])

  const gridGroups = useMemo(() => groups.map((group) => ({
    label: group.label ? (isEnglish ? group.label : group.labelZh || group.label) : undefined,
    columns: group.columns.map((column) => ({
      key: column.key,
      label: isEnglish ? column.label : column.labelZh || column.label,
      width: column.width,
      render: (row: ObjectMiscRow) => {
        const value = column.value(row, isEnglish)
        if (column.key !== 'name' || row.source !== 'vsys') return value
        return (
          <button
            type="button"
            className="cwui-link"
            title={row.name}
            onClick={(event) => {
              event.stopPropagation()
              openEdit(row)
            }}
          >
            {value}
          </button>
        )
      }
    }))
  })), [groups, isEnglish, openEdit])

  const openAdd = (): void => setEditor({ mode: 'add', row: null })
  const closeEditor = (): void => setEditor(null)
  const savedEditor = (): void => {
    setEditor(null)
    reload()
  }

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
      for (const row of selectedCustom) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(row.name) }))
      }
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

  return (
    <div className={`cwui-page cwui-object-misc cwui-object-misc-detail-engine cwui-object-misc-${pageId.replace(/[^a-z0-9]+/gi, '-')}`}>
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
        showCheckboxes={actions.some((action) => action === 'delete' || action === 'clone')}
        canSelect={() => true}
      />
      {actionDefs.length > 0 ? <CwActionBar actions={actionDefs} /> : null}
      {editor ? (
        <Fragment key={`${editor.mode}:${editor.row?.key ?? 'new'}`}>
          {renderEditor({
            mode: editor.mode,
            row: editor.row,
            rows: entries,
            isEnglish,
            baseXPath,
            steps,
            vsysName,
            onClose: closeEditor,
            onSaved: savedEditor
          })}
        </Fragment>
      ) : null}
      {cloneSource ? (
        <CwDialog
          title={isEnglish ? `Clone ${title}` : `克隆${titleZh}`}
          isEnglish={isEnglish}
          width={520}
          onCancel={() => {
            setCloneSource(null)
            setCloneName('')
          }}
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
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void saveClone()
                  }
                }}
              />
            </CwFormRow>
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}

function readReferenceLines(entry: XmlElement, tag: string): string {
  return readChildMembers(entry, tag).join('\n')
}

function readThreatAction(entry: XmlElement): string {
  return entryAction(entry, 'default-action')
}

function setThreatAction(entry: XmlElement, value: string): void {
  let node = entry.children.find((child) => child.tag === 'default-action')
  if (!node) {
    node = emptyElement('default-action')
    entry.children.push(node)
  }
  const blockIp = node.children.find((child) => child.tag === 'block-ip')
  if (value === 'block-ip') {
    if (!blockIp) node.children.push(emptyElement('block-ip'))
    node.text = ''
  } else {
    node.children = node.children.filter((child) => child.tag !== 'block-ip')
    node.text = value
  }
}

function validThreatId(kind: 'spyware' | 'vulnerability', id: string): boolean {
  if (!/^\d+$/.test(id)) return false
  const value = Number(id)
  if (kind === 'spyware') return (value >= 15000 && value <= 18000) || (value >= 6900001 && value <= 7000000)
  return (value >= 41000 && value <= 45000) || (value >= 6800001 && value <= 6900000)
}

export interface ThreatSignatureDialogProps extends ObjectMiscDetailEditorContext {
  kind: 'spyware' | 'vulnerability'
}

export function ThreatSignatureDialog({
  kind,
  mode,
  row,
  rows,
  isEnglish,
  baseXPath,
  onClose,
  onSaved
}: ThreatSignatureDialogProps): JSX.Element {
  const { notify } = useApp()
  const original = useMemo(() => row?.entry ?? emptyElement('entry', { name: '' }), [row])
  const [tab, setTab] = useState<'config' | 'signatures'>('config')
  const [threatId, setThreatId] = useState(row?.name ?? '')
  const [name, setName] = useState(entryText(original, 'threatname'))
  const [comment, setComment] = useState(entryText(original, 'comment'))
  const [severity, setSeverity] = useState(entryText(original, 'severity'))
  const [direction, setDirection] = useState(entryText(original, 'direction'))
  const [defaultAction, setDefaultAction] = useState(readThreatAction(original) || 'alert')
  const [affected, setAffected] = useState(() => {
    if (kind !== 'vulnerability') return 'client'
    const client = entryText(original, 'affected-host', 'client') === 'yes'
    const server = entryText(original, 'affected-host', 'server') === 'yes'
    if (client && server) return 'both'
    if (server) return 'server'
    if (client) return 'client'
    return mode === 'add' ? 'client' : ''
  })
  const [cve, setCve] = useState(readReferenceLines(original, 'cve'))
  const [bugtraq, setBugtraq] = useState(readReferenceLines(original, 'bugtraq'))
  const [vendor, setVendor] = useState(readReferenceLines(original, 'vendor'))
  const [reference, setReference] = useState(readReferenceLines(original, 'reference'))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const threatLabel = kind === 'spyware' ? (isEnglish ? 'Custom Spyware Signature' : '自定义间谍软件签名') : (isEnglish ? 'Custom Vulnerability Signature' : '自定义漏洞签名')
  const idHint = kind === 'spyware' ? '15000 - 18000 & 6900001 - 7000000' : '41000 - 45000 & 6800001 - 6900000'
  const severityOptions = ['info', 'low', 'medium', 'high', 'critical']
  const directionOptions = ['client-to-server', 'server-to-client', 'both']
  const actionOptions = ['alert', 'allow', 'block', 'drop', 'reset-both', 'reset-client', 'reset-server', 'block-ip']
  const signatureCount = [
    ...(entryChild(original, 'signature', 'standard')?.children ?? []),
    ...(entryChild(original, 'signature', 'combination')?.children ?? [])
  ].filter((child) => child.tag === 'entry').length

  const save = async (): Promise<void> => {
    if (saving) return
    const id = threatId.trim()
    const label = name.trim()
    setError('')
    if (!id) {
      setError(isEnglish ? 'Threat ID is required.' : '请输入威胁 ID。')
      return
    }
    if (mode === 'add' || id !== row?.name) {
      if (!validThreatId(kind, id)) {
        setError(isEnglish ? `Threat ID must be in ${idHint}.` : `威胁 ID 必须在 ${idHint} 范围内。`)
        return
      }
      if (rows.some((item) => item.name === id)) {
        setError(isEnglish ? 'A signature with this Threat ID already exists.' : '已存在相同威胁 ID 的签名。')
        return
      }
    }
    if (!label) {
      setError(isEnglish ? 'Name is required.' : '请输入名称。')
      return
    }
    if (label.length > 255) {
      setError(isEnglish ? 'Name must be 255 characters or fewer.' : '名称不能超过 255 个字符。')
      return
    }
    if (!severity) {
      setError(isEnglish ? 'Severity is required.' : '请选择严重性。')
      return
    }
    if (!direction) {
      setError(isEnglish ? 'Direction is required.' : '请选择方向。')
      return
    }
    if (kind === 'vulnerability' && !affected) {
      setError(isEnglish ? 'Affected System is required.' : '请选择受影响系统。')
      return
    }
    setSaving(true)
    try {
      const updated = row ? cloneElement(row.entry) : emptyElement('entry')
      updated.attributes.name = id
      setChildText(updated, 'threatname', label)
      setChildText(updated, 'comment', comment)
      setChildText(updated, 'severity', severity)
      setChildText(updated, 'direction', direction)
      if (kind === 'vulnerability') {
        const host = ensureChildNode(updated, 'affected-host')
        setChildBoolean(host, 'client', affected === 'client' || affected === 'both')
        setChildBoolean(host, 'server', affected === 'server' || affected === 'both')
      }
      if (defaultAction !== (readThreatAction(original) || 'alert')) {
        setThreatAction(updated, defaultAction)
      }
      setChildMembers(updated, 'cve', cve.split(/[\n,]/).map((item) => item.trim()).filter(Boolean))
      setChildMembers(updated, 'bugtraq', bugtraq.split(/[\n,]/).map((item) => item.trim()).filter(Boolean))
      setChildMembers(updated, 'vendor', vendor.split(/[\n,]/).map((item) => item.trim()).filter(Boolean))
      setChildMembers(updated, 'reference', reference.split(/\n/).map((item) => item.trim()).filter(Boolean))
      if (mode === 'add') {
        await unwrap(window.pa.executeRawApi({ action: 'set', xpath: baseXPath, element: serializeElement(updated) }))
      } else if (row) {
        if (id !== row.name) {
          await unwrap(window.pa.executeRawApi({
            action: 'rename',
            xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`,
            newname: id
          }))
        }
        await unwrap(window.pa.executeRawApi({
          action: 'edit',
          xpath: `${baseXPath}/entry[@name='${id.replace(/'/g, '&apos;')}']`,
          element: serializeElement(updated)
        }))
      }
      notify(isEnglish ? `${threatLabel} saved.` : `${threatLabel}已保存。`, 'success')
      onSaved()
    } catch (saveError) {
      setError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <CwDialog
      title={threatLabel}
      isEnglish={isEnglish}
      width={820}
      onCancel={onClose}
      onConfirm={() => void save()}
      confirmDisabled={saving}
      className="cwui-threat-dialog"
    >
      <div className="cwui-dialog-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'config'} className={`cwui-dialog-tab ${tab === 'config' ? 'is-active' : ''}`} onClick={() => setTab('config')}>{isEnglish ? 'Configuration' : '配置'}</button>
        <button type="button" role="tab" aria-selected={tab === 'signatures'} className={`cwui-dialog-tab ${tab === 'signatures' ? 'is-active' : ''}`} onClick={() => setTab('signatures')}>{isEnglish ? 'Signatures' : '签名'}</button>
      </div>
      {tab === 'config' ? (
        <div className="cwui-threat-body">
          <fieldset className="cwui-fieldset">
            <legend>{isEnglish ? 'General' : '常规'}</legend>
            <div className="cwui-threat-grid">
              <label className="cwui-threat-field">
                <span>{isEnglish ? 'Threat ID' : '威胁 ID'}</span>
                <input id="cw-threat-id" className="cwui-input" value={threatId} disabled={mode === 'edit'} maxLength={20} spellCheck={false} onChange={(event) => setThreatId(event.target.value.replace(/\s/g, ''))} />
                <small>{idHint}</small>
              </label>
              <label className="cwui-threat-field">
                <span>{isEnglish ? 'Name' : '名称'}</span>
                <input id="cw-threat-name" className={`cwui-input ${!name.trim() ? 'is-invalid' : ''}`} value={name} maxLength={255} spellCheck={false} onChange={(event) => setName(event.target.value)} />
              </label>
              <label className="cwui-threat-field cwui-threat-span">
                <span>{isEnglish ? 'Comment' : '备注'}</span>
                <input id="cw-threat-comment" className="cwui-input" value={comment} maxLength={1023} spellCheck={false} onChange={(event) => setComment(event.target.value)} />
              </label>
            </div>
          </fieldset>
          <fieldset className="cwui-fieldset">
            <legend>{isEnglish ? 'Properties' : '属性'}</legend>
            <div className="cwui-threat-grid">
              <label className="cwui-threat-field">
                <span>{isEnglish ? 'Severity' : '严重性'}</span>
                <select id="cw-threat-severity" className={`cwui-select ${!severity ? 'is-invalid' : ''}`} value={severity} onChange={(event) => setSeverity(event.target.value)}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {[...new Set([...(severity ? [severity] : []), ...severityOptions])].map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
              <label className="cwui-threat-field">
                <span>{isEnglish ? 'Direction' : '方向'}</span>
                <select id="cw-threat-direction" className={`cwui-select ${!direction ? 'is-invalid' : ''}`} value={direction} onChange={(event) => setDirection(event.target.value)}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {[...new Set([...(direction ? [direction] : []), ...directionOptions])].map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
              <label className="cwui-threat-field">
                <span>{isEnglish ? 'Default Action' : '默认操作'}</span>
                <select id="cw-threat-action" className="cwui-select" value={defaultAction} onChange={(event) => setDefaultAction(event.target.value)}>
                  {[...new Set([...(defaultAction ? [defaultAction] : []), ...actionOptions])].map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
              {kind === 'vulnerability' ? (
                <label className="cwui-threat-field">
                  <span>{isEnglish ? 'Affected System' : '受影响系统'}</span>
                  <select id="cw-threat-affected" className={`cwui-select ${!affected ? 'is-invalid' : ''}`} value={affected} onChange={(event) => setAffected(event.target.value)}>
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    <option value="client">client</option>
                    <option value="server">server</option>
                    <option value="both">both</option>
                  </select>
                </label>
              ) : null}
            </div>
          </fieldset>
          <fieldset className="cwui-fieldset">
            <legend>{isEnglish ? 'References (one reference per line)' : '参考（每行一条）'}</legend>
            <div className="cwui-threat-grid">
              <label className="cwui-threat-field">
                <span>CVE</span>
                <textarea id="cw-threat-cve" className="cwui-input cwui-textarea" rows={2} value={cve} spellCheck={false} placeholder="CVE-1999-0001" onChange={(event) => setCve(event.target.value)} />
              </label>
              <label className="cwui-threat-field">
                <span>Bugtraq</span>
                <textarea id="cw-threat-bugtraq" className="cwui-input cwui-textarea" rows={2} value={bugtraq} spellCheck={false} placeholder="bugtraq id" onChange={(event) => setBugtraq(event.target.value)} />
              </label>
              <label className="cwui-threat-field">
                <span>{isEnglish ? 'Vendor' : '供应商'}</span>
                <textarea id="cw-threat-vendor" className="cwui-input cwui-textarea" rows={2} value={vendor} spellCheck={false} placeholder="MS03-026" onChange={(event) => setVendor(event.target.value)} />
              </label>
              <label className="cwui-threat-field">
                <span>{isEnglish ? 'Reference' : '参考'}</span>
                <textarea id="cw-threat-reference" className="cwui-input cwui-textarea" rows={2} value={reference} spellCheck={false} placeholder="en.wikipedia.org/wiki/Virus" onChange={(event) => setReference(event.target.value)} />
              </label>
            </div>
          </fieldset>
          {error ? <div className="cwui-form-error">{error}</div> : null}
        </div>
      ) : (
        <div className="cwui-threat-body">
          <fieldset className="cwui-fieldset">
            <legend>{isEnglish ? 'Signatures' : '签名'}</legend>
            <div className="cwui-object-misc-note">
              {signatureCount > 0
                ? (isEnglish ? `${signatureCount} signature entry(ies) are configured. Existing signature XML is preserved when saving this dialog; raw signature editing is not exposed here.` : `已配置 ${signatureCount} 条签名条目。保存此弹窗时会保留现有签名 XML；此处暂不提供原始签名编辑。`)
                : (isEnglish ? 'No signatures are configured. Existing signature data is preserved when saving.' : '尚未配置签名。保存时会保留现有签名数据。')}
            </div>
          </fieldset>
        </div>
      )}
    </CwDialog>
  )
}

const COLUMNS: ObjectMiscColumn[] = [
  { key: 'name', label: 'NAME', labelZh: '名称', width: 220, value: (row) => entryText(row.entry, 'threatname') || row.name },
  { key: 'threatId', label: 'THREAT ID', labelZh: '威胁 ID', width: 120, value: (row) => row.name },
  { key: 'location', label: 'LOCATION', labelZh: '位置', width: 110, value: (row) => row.location },
  { key: 'severity', label: 'SEVERITY', labelZh: '严重性', width: 100, value: (row) => entryText(row.entry, 'severity') || '—' },
  { key: 'direction', label: 'DIRECTION', labelZh: '方向', width: 110, value: (row) => entryText(row.entry, 'direction') || '—' },
  { key: 'defaultAction', label: 'DEFAULT ACTION', labelZh: '默认操作', width: 140, value: (row) => entryAction(row.entry, 'default-action') || '—' },
  { key: 'comment', label: 'COMMENT', labelZh: '备注', width: 260, value: (row) => entryText(row.entry, 'comment') || '—' }
]

export function ClassicSpywarePage(): JSX.Element {
  const { session } = useApp()
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo<PathStep[]>(() => [
    { key: 'devices' },
    { key: 'entry', name: OBJECT_MISC_DEVICE_NAME },
    { key: 'vsys' },
    { key: 'entry', name: vsysName },
    { key: 'threats' },
    { key: 'spyware' }
  ], [vsysName])
  const baseXPath = `/config/devices/entry[@name='${OBJECT_MISC_DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/threats/spyware`
  const groups = useMemo<ObjectMiscColumnGroup[]>(() => [{ columns: COLUMNS }], [])
  return (
    <ObjectMiscDetailPage
      pageId="objects/custom-objects/spyware"
      title="Spyware"
      titleZh="间谍软件"
      baseXPath={baseXPath}
      steps={steps}
      groups={groups}
      actions={['add', 'delete', 'export']}
      exportName="custom-spyware"
      renderEditor={(context) => <ThreatSignatureDialog {...context} kind="spyware" />}
    />
  )
}
