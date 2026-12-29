import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileDown, Laptop, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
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
import { usePagedList } from '../lib/use-paged-list'
import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Field,
  IconButton,
  Modal,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SelectInput,
  SkeletonRows,
  Textarea,
  TextInput
} from '../components/ui'
import {
  BulkCheckbox,
  childOf,
  downloadCsv,
  entryXPath,
  readText,
  setLeaf,
  setYesNo
} from './deviceMiscNative'
import './VmInfoSourcesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
type VmType = 'AWS-VPC' | 'Google-Compute-Engine' | 'VMware-ESXi' | 'VMware-vCenter'
type GceAuthType = 'service-in-gce' | 'service-account'
const VM_TYPES: Array<{ key: VmType; en: string; zh: string }> = [
  { key: 'AWS-VPC', en: 'AWS VPC', zh: 'AWS VPC' },
  { key: 'Google-Compute-Engine', en: 'Google Compute Engine', zh: 'Google Compute Engine' },
  { key: 'VMware-ESXi', en: 'VMware ESXi', zh: 'VMware ESXi' },
  { key: 'VMware-vCenter', en: 'VMware vCenter', zh: 'VMware vCenter' }
]

interface VmEditor {
  isNew: boolean
  originalName: string
  name: string
  type: VmType
  description: string
  enabled: boolean
  source: string
  accessKeyId: string
  secretAccessKey: string
  confirmSecretAccessKey: string
  updateInterval: string
  timeoutEnable: boolean
  timeout: string
  vpcId: string
  gceAuthType: GceAuthType
  serviceAccountCred: string
  projectId: string
  zoneName: string
  port: string
  username: string
  password: string
}

interface VmRow {
  key: string
  name: string
  entry: XmlElement
  type: VmType
  enabled: boolean
  source: string
  status: string
}

function sourceSteps(vsys: string): PathStep[] {
  return [
    { key: 'devices' },
    { key: 'entry', name: DEVICE_NAME },
    { key: 'vsys' },
    { key: 'entry', name: vsys },
    { key: 'vm-info-source' }
  ]
}

function baseXPath(vsys: string): string {
  return `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys.replace(/'/g, '&apos;')}']/vm-info-source`
}

function typeEntry(entry: XmlElement): { type: VmType; node: XmlElement | null } {
  for (const item of VM_TYPES) {
    const node = childOf(entry, item.key)
    if (node) return { type: item.key, node }
  }
  return { type: 'AWS-VPC', node: null }
}

function typeLabel(type: VmType, isEnglish: boolean): string {
  return VM_TYPES.find((item) => item.key === type)?.[isEnglish ? 'en' : 'zh'] ?? type
}

function readEditor(row: VmRow): VmEditor {
  const { type, node } = typeEntry(row.entry)
  const gceAuth = childOf(node, 'service-auth-type')
  const authType: GceAuthType = childOf(gceAuth, 'service-account')
    ? 'service-account'
    : 'service-in-gce'
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    type,
    description: readText(node, 'description'),
    enabled: row.enabled,
    source: readText(node, 'source'),
    accessKeyId: readText(node, 'access-key-id'),
    secretAccessKey: '',
    confirmSecretAccessKey: '',
    updateInterval:
      readText(node, 'update-interval') ||
      (type === 'AWS-VPC' || type === 'Google-Compute-Engine' ? '60' : '5'),
    timeoutEnable: readText(node, 'vm-info-timeout-enable') === 'yes',
    timeout: readText(node, 'vm-info-timeout') || '2',
    vpcId: readText(node, 'vpc-id'),
    gceAuthType: authType,
    serviceAccountCred: '',
    projectId: readText(node, 'project-id'),
    zoneName: readText(node, 'zone-name'),
    port: readText(node, 'port') || '443',
    username: readText(node, 'username'),
    password: ''
  }
}

function blankEditor(type: VmType = 'AWS-VPC'): VmEditor {
  return {
    isNew: true,
    originalName: '',
    name: '',
    type,
    description: '',
    enabled: true,
    source: '',
    accessKeyId: '',
    secretAccessKey: '',
    confirmSecretAccessKey: '',
    updateInterval:
      type === 'AWS-VPC' || type === 'Google-Compute-Engine' ? '60' : '5',
    timeoutEnable: false,
    timeout: '2',
    vpcId: '',
    gceAuthType: 'service-in-gce',
    serviceAccountCred: '',
    projectId: '',
    zoneName: '',
    port: '443',
    username: '',
    password: ''
  }
}

/**
 * Clone the entry and pinpoint the managed type branch. Unknown entries and
 * unknown fields inside the branch are preserved when the type is unchanged.
 */
function buildEntry(editor: VmEditor, original: XmlElement | null): XmlElement {
  const name = editor.isNew ? editor.name.trim() : editor.originalName.trim()
  const entry = original ? cloneElement(original) : emptyElement('entry', { name })
  entry.attributes = { ...entry.attributes, name }
  const current = typeEntry(entry)
  let branch: XmlElement
  if (current.type === editor.type && current.node) {
    branch = cloneElement(current.node)
    entry.children = entry.children.filter((child) => child.tag !== current.type)
  } else {
    branch = emptyElement(editor.type)
    entry.children = entry.children.filter(
      (child) => !VM_TYPES.some((item) => item.key === child.tag)
    )
  }
  entry.children.push(branch)

  setLeaf(branch, 'description', editor.description)
  setYesNo(branch, 'disabled', !editor.enabled)
  setYesNo(branch, 'vm-info-timeout-enable', editor.timeoutEnable)
  setLeaf(branch, 'vm-info-timeout', editor.timeout)
  setLeaf(branch, 'update-interval', editor.updateInterval)

  if (editor.type === 'AWS-VPC') {
    setLeaf(branch, 'source', editor.source)
    setLeaf(branch, 'access-key-id', editor.accessKeyId)
    if (editor.secretAccessKey) setLeaf(branch, 'secret-access-key', editor.secretAccessKey)
    setLeaf(branch, 'vpc-id', editor.vpcId)
  } else if (editor.type === 'Google-Compute-Engine') {
    const existingAuth = childOf(branch, 'service-auth-type')
    const auth = existingAuth ? cloneElement(existingAuth) : emptyElement('service-auth-type')
    // Keep unknown auth children; only the known auth choice is replaced.
    auth.children = auth.children.filter(
      (child) => child.tag !== 'service-account' && child.tag !== 'service-in-gce'
    )
    if (editor.gceAuthType === 'service-account') {
      const existingAccount = childOf(existingAuth, 'service-account')
      const account = existingAccount
        ? cloneElement(existingAccount)
        : emptyElement('service-account')
      if (editor.serviceAccountCred) {
        setLeaf(account, 'service-account-cred', editor.serviceAccountCred)
      }
      auth.children.push(account)
    } else {
      auth.children.push(emptyElement('service-in-gce'))
    }
    branch.children = branch.children.filter((child) => child.tag !== 'service-auth-type')
    branch.children.push(auth)
    setLeaf(branch, 'project-id', editor.projectId)
    setLeaf(branch, 'zone-name', editor.zoneName)
  } else {
    setLeaf(branch, 'source', editor.source)
    setLeaf(branch, 'port', editor.port)
    setLeaf(branch, 'username', editor.username)
    if (editor.password) setLeaf(branch, 'password', editor.password)
  }
  return entry
}

export function VmInfoSourcesPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps = useMemo(() => sourceSteps(vsys), [vsys])
  const base = useMemo(() => baseXPath(vsys), [vsys])

  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [editor, setEditor] = useState<VmEditor | null>(null)
  const [originalEditorEntry, setOriginalEditorEntry] = useState<XmlElement | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: base }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement =>
              child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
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
  }, [base, reloadKey, steps])

  const rows = useMemo<VmRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return [...entries]
      .map((entry) => {
        const name = entry.attributes.name ?? ''
        const { type, node } = typeEntry(entry)
        const source = readText(node, 'source') || readText(node, 'project-id') || '—'
        const enabled = readText(node, 'disabled') !== 'yes'
        return { key: name, name, entry, type, enabled, source, status: '—' }
      })
      .filter(
        (row) =>
          !needle ||
          [row.name, row.source, typeLabel(row.type, isEnglish), row.enabled ? 'enabled' : 'disabled']
            .join(' ')
            .toLowerCase()
            .includes(needle)
      )
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
  }, [entries, isEnglish, query])

  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)
  const selectedRows = useMemo(
    () => rows.filter((row) => selected.has(row.key)),
    [rows, selected]
  )
  const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.key))
  const someSelected = rows.some((row) => selected.has(row.key))
  const pageSelected = pageItems.length > 0 && pageItems.every((row) => selected.has(row.key))
  const pageSomeSelected = pageItems.some((row) => selected.has(row.key))

  const setFilteredSelected = (checked: boolean): void => {
    setSelected(checked ? new Set(rows.map((row) => row.key)) : new Set())
  }
  const setPageSelected = (checked: boolean): void => {
    setSelected((current) => {
      const next = new Set(current)
      for (const row of pageItems) {
        if (checked) next.add(row.key)
        else next.delete(row.key)
      }
      return next
    })
  }
  const setRowSelected = (name: string, checked: boolean): void => {
    setSelected((current) => {
      const next = new Set(current)
      if (checked) next.add(name)
      else next.delete(name)
      return next
    })
  }

  const openCreate = (): void => {
    setEditor(blankEditor())
    setOriginalEditorEntry(null)
    setFormError('')
  }

  const openEdit = (row: VmRow): void => {
    setEditor(readEditor(row))
    setOriginalEditorEntry(row.entry)
    setFormError('')
  }

  const updateEditor = (patch: Partial<VmEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const validate = (): string => {
    if (!editor) return ''
    if (!editor.name.trim() && editor.isNew)
      return isEnglish ? 'Name is required.' : '名称为必填项。'
    if (
      editor.isNew &&
      entries.some((entry) => (entry.attributes.name ?? '') === editor.name.trim())
    ) {
      return isEnglish
        ? 'A source with this name already exists.'
        : '已存在同名信息源。'
    }
    if (editor.name.trim().length > 63)
      return isEnglish ? 'Name must be at most 63 characters.' : '名称最多 63 个字符。'
    if (editor.type === 'AWS-VPC') {
      if (!editor.source.trim()) return isEnglish ? 'Source is required.' : 'Source 为必填项。'
      if (!editor.accessKeyId.trim())
        return isEnglish ? 'Access Key ID is required.' : 'Access Key ID 为必填项。'
      if (editor.isNew && !editor.secretAccessKey)
        return isEnglish ? 'Secret Access Key is required.' : 'Secret Access Key 为必填项。'
      if (editor.secretAccessKey !== editor.confirmSecretAccessKey)
        return isEnglish
          ? 'Secret Access Key confirmation does not match.'
          : '两次输入的 Secret Access Key 不一致。'
      if (!editor.vpcId.trim()) return isEnglish ? 'VPC ID is required.' : 'VPC ID 为必填项。'
    } else if (editor.type === 'Google-Compute-Engine') {
      if (!editor.projectId.trim())
        return isEnglish ? 'Project ID is required.' : 'Project ID 为必填项。'
      if (!editor.zoneName.trim())
        return isEnglish ? 'Zone Name is required.' : 'Zone Name 为必填项。'
      if (editor.gceAuthType === 'service-account' && editor.isNew && !editor.serviceAccountCred)
        return isEnglish
          ? 'Service Account JSON credential is required.'
          : 'Service Account JSON 凭据为必填项。'
    } else if (!editor.source.trim()) {
      return isEnglish ? 'Source is required.' : 'Source 为必填项。'
    }
    return ''
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const validation = validate()
    if (validation) {
      setFormError(validation)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = buildEntry(editor, editor.isNew ? null : originalEditorEntry)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: base, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: entryXPath(base, editor.originalName),
                element: serializeElement(entry)
              }
        )
      )
      setEditor(null)
      setOriginalEditorEntry(null)
      notify(
        isEnglish
          ? 'VM Information Source saved to candidate configuration.'
          : 'VM 信息源已保存到候选配置（尚未提交）。',
        'success'
      )
      reload()
    } catch (saveError) {
      setFormError(messageOf(saveError))
    } finally {
      setSaving(false)
    }
  }

  const removeSelected = async (): Promise<void> => {
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete VM Information Source' : '删除 VM 信息源',
      message: isEnglish
        ? `Delete ${selectedRows.length} selected source(s)?`
        : `确定删除选中的 ${selectedRows.length} 个信息源吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    setDeleting(true)
    try {
      for (const row of selectedRows) {
        await unwrap(
          window.pa.executeRawApi({
            action: 'delete',
            xpath: entryXPath(base, row.name)
          })
        )
      }
      setSelected(new Set())
      reload()
      notify(
        isEnglish
          ? 'Deleted from candidate configuration.'
          : '已从候选配置删除。',
        'success'
      )
    } catch (deleteError) {
      notify(messageOf(deleteError), 'error')
    } finally {
      setDeleting(false)
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Enabled', 'Source', 'Type', 'Status']
    const lines = rows.map((row) => [
      row.name,
      row.enabled ? 'yes' : 'no',
      row.source,
      typeLabel(row.type, isEnglish),
      row.status
    ])
    downloadCsv('vm-information-sources.csv', header, lines)
  }

  const submitEditor = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const closeEditor = (): void => {
    setEditor(null)
    setOriginalEditorEntry(null)
    setFormError('')
  }

  const isAws = editor?.type === 'AWS-VPC'
  const isGce = editor?.type === 'Google-Compute-Engine'
  const isVmware =
    editor?.type === 'VMware-ESXi' || editor?.type === 'VMware-vCenter'
  const loadingState = loading && entries.length === 0 && !error

  return (
    <div className="page vm-sources-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > VM Info Source' : '设备 > VM 信息源'}
        title={isEnglish ? 'VM Information Sources' : 'VM 信息源'}
        description={
          isEnglish
            ? 'Discover VM instances from AWS VPC, Google Compute Engine and VMware so they can be used in dynamic address groups and policies.'
            : '从 AWS VPC、Google Compute Engine 与 VMware 发现虚拟机，用于动态地址组与策略。'
        }
        actions={
          <>
            <Button
              variant="secondary"
              icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
              onClick={reload}
              disabled={loading}
            >
              {isEnglish ? 'Refresh Connected' : '刷新已连接'}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={offline}
            >
              {isEnglish ? 'Add' : '添加'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load VM information sources: ' : 'VM 信息源读取失败：'}
          {error}
          <button type="button" className="text-link vm-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel vm-panel">
        <div className="panel-toolbar vm-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish
                ? 'Search name, source or type...'
                : '搜索名称、来源或类型...'
            }
          />
          <div className="toolbar-meta vm-toolbar-meta">
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${total} matched` : `筛选出 ${total} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${total} source(s)` : `共 ${total} 个信息源`}</span>
            )}
            <Button
              variant="secondary"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={rows.length === 0}
            >
              PDF/CSV
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Laptop size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching VM information sources'
                  : '没有匹配的 VM 信息源'
                : isEnglish
                  ? 'No VM information sources yet'
                  : '还没有 VM 信息源'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Add a source so PAN-OS can discover VM instances for dynamic address groups.'
                  : '添加信息源，让 PAN-OS 可发现用于动态地址组的虚拟机。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={openCreate}
                  disabled={offline}
                >
                  {isEnglish ? 'Add' : '添加'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="bulk-bar">
              <BulkCheckbox
                checked={allSelected}
                indeterminate={someSelected && !allSelected}
                disabled={offline || deleting}
                label={isEnglish ? `Select all (${rows.length})` : `全选（${rows.length}）`}
                ariaLabel={isEnglish ? 'Select all sources' : '全选 VM 信息源'}
                onChange={setFilteredSelected}
              />
              <span className="bulk-count">
                {isEnglish ? `${selected.size} selected` : `已选 ${selected.size} 项`}
              </span>
              {selected.size > 0 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelected(new Set())}
                  disabled={deleting}
                >
                  {isEnglish ? 'Clear selection' : '清除选择'}
                </Button>
              ) : null}
              <div className="bulk-actions">
                <Button
                  size="sm"
                  variant="danger"
                  icon={<Trash2 size={15} />}
                  onClick={() => void removeSelected()}
                  disabled={offline || selectedRows.length === 0 || deleting}
                  loading={deleting}
                >
                  {isEnglish ? 'Delete selected' : '删除所选'}
                </Button>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table bulk-table vm-table">
                <thead>
                  <tr>
                    <th className="bulk-select-col" scope="col">
                      <BulkCheckbox
                        checked={pageSelected}
                        indeterminate={pageSomeSelected && !pageSelected}
                        disabled={offline || deleting}
                        ariaLabel={isEnglish ? 'Select current page' : '全选当前页'}
                        title={isEnglish ? 'Select current page' : '全选当前页'}
                        onChange={setPageSelected}
                      />
                    </th>
                    <th style={{ width: '22%' }}>{isEnglish ? 'Name' : '名称'}</th>
                    <th style={{ width: '9%' }}>{isEnglish ? 'Enabled' : '已启用'}</th>
                    <th style={{ width: '26%' }}>{isEnglish ? 'Source' : '来源'}</th>
                    <th style={{ width: '17%' }}>{isEnglish ? 'Type' : '类型'}</th>
                    <th style={{ width: '9%' }}>{isEnglish ? 'Status' : '状态'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr
                      key={row.key}
                      className={selected.has(row.key) ? 'bulk-row-selected' : undefined}
                    >
                      <td
                        className="bulk-select-col"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <Checkbox
                          checked={selected.has(row.key)}
                          onChange={(event) => setRowSelected(row.key, event.target.checked)}
                          disabled={offline || deleting}
                          aria-label={
                            isEnglish ? `Select ${row.name}` : `选择 ${row.name}`
                          }
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          onClick={() => openEdit(row)}
                          disabled={loading}
                        >
                          {row.name}
                        </button>
                      </td>
                      <td>
                        <Checkbox
                          checked={row.enabled}
                          disabled
                          readOnly
                          aria-label={isEnglish ? 'Enabled' : '已启用'}
                        />
                      </td>
                      <td>
                        <span className="cell-description" title={row.source}>
                          {row.source}
                        </span>
                      </td>
                      <td>
                        <Badge tone="blue">{typeLabel(row.type, isEnglish)}</Badge>
                      </td>
                      <td className="muted">{row.status}</td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? 'Edit' : '编辑'}
                            onClick={() => openEdit(row)}
                            disabled={loading}
                          >
                            <Pencil size={15} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </section>

      <Modal
        open={editor !== null}
        title={
          isEnglish ? 'VM Information Source Configuration' : 'VM 信息源配置'
        }
        width={680}
        onClose={closeEditor}
        footer={
          <>
            <Button onClick={closeEditor} disabled={saving}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="vm-editor-form"
              loading={saving}
              disabled={saving || offline || !editor}
            >
              {isEnglish ? 'Save' : '保存'}
            </Button>
          </>
        }
      >
        {editor ? (
          <form id="vm-editor-form" className="form-stack" onSubmit={submitEditor}>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <Field label={isEnglish ? 'Name' : '名称'} required>
              <TextInput
                value={editor.name}
                disabled={!editor.isNew || saving}
                maxLength={63}
                spellCheck={false}
                autoFocus={editor.isNew}
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </Field>
            <Field label={isEnglish ? 'Type' : '类型'}>
              <SelectInput
                value={editor.type}
                disabled={saving}
                onChange={(event) => {
                  const type = event.target.value as VmType
                  updateEditor({
                    type,
                    updateInterval:
                      type === 'AWS-VPC' || type === 'Google-Compute-Engine'
                        ? '60'
                        : '5'
                  })
                }}
              >
                {VM_TYPES.map((item) => (
                  <option key={item.key} value={item.key}>
                    {isEnglish ? item.en : item.zh}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label={isEnglish ? 'Description' : '描述'}>
              <TextInput
                value={editor.description}
                maxLength={255}
                spellCheck={false}
                disabled={saving}
                onChange={(event) => updateEditor({ description: event.target.value })}
              />
            </Field>
            <Checkbox
              checked={editor.enabled}
              disabled={saving}
              onChange={(event) => updateEditor({ enabled: event.target.checked })}
              label={isEnglish ? 'Enabled' : '启用'}
            />

            {isAws ? (
              <div className="vm-type-section">
                <Field label={isEnglish ? 'Source' : 'Source'}>
                  <TextInput
                    value={editor.source}
                    placeholder="ec2.amazonaws.com"
                    spellCheck={false}
                    disabled={saving}
                    onChange={(event) => updateEditor({ source: event.target.value })}
                  />
                </Field>
                <Field label="Access Key ID">
                  <TextInput
                    value={editor.accessKeyId}
                    maxLength={255}
                    spellCheck={false}
                    autoComplete="off"
                    disabled={saving}
                    onChange={(event) => updateEditor({ accessKeyId: event.target.value })}
                  />
                </Field>
                <Field label="Secret Access Key">
                  <TextInput
                    type="password"
                    value={editor.secretAccessKey}
                    maxLength={255}
                    autoComplete="new-password"
                    disabled={saving}
                    placeholder={
                      editor.isNew
                        ? undefined
                        : isEnglish
                          ? 'Leave blank to keep current key'
                          : '留空保持当前密钥'
                    }
                    onChange={(event) => updateEditor({ secretAccessKey: event.target.value })}
                  />
                </Field>
                <Field label="Confirm Secret Access Key">
                  <TextInput
                    type="password"
                    value={editor.confirmSecretAccessKey}
                    maxLength={255}
                    autoComplete="new-password"
                    disabled={saving}
                    onChange={(event) =>
                      updateEditor({ confirmSecretAccessKey: event.target.value })
                    }
                  />
                </Field>
                <Field label={isEnglish ? 'Update Interval (sec)' : '更新间隔（秒）'}>
                  <TextInput
                    value={editor.updateInterval}
                    inputMode="numeric"
                    disabled={saving}
                    onChange={(event) =>
                      updateEditor({
                        updateInterval: event.target.value.replace(/[^\d]/g, '')
                      })
                    }
                  />
                </Field>
                <Checkbox
                  checked={editor.timeoutEnable}
                  disabled={saving}
                  onChange={(event) =>
                    updateEditor({ timeoutEnable: event.target.checked })
                  }
                  label={
                    isEnglish
                      ? 'Enable timeout when source is disconnected'
                      : '源断开时启用超时'
                  }
                />
                <Field label={isEnglish ? 'Timeout (hours)' : '超时（小时）'}>
                  <TextInput
                    value={editor.timeout}
                    inputMode="numeric"
                    disabled={!editor.timeoutEnable || saving}
                    onChange={(event) =>
                      updateEditor({ timeout: event.target.value.replace(/[^\d]/g, '') })
                    }
                  />
                </Field>
                <Field label="VPC ID">
                  <TextInput
                    value={editor.vpcId}
                    maxLength={255}
                    spellCheck={false}
                    disabled={saving}
                    onChange={(event) => updateEditor({ vpcId: event.target.value })}
                  />
                </Field>
              </div>
            ) : null}

            {isGce ? (
              <div className="vm-type-section">
                <Field label={isEnglish ? 'Service Auth Type' : '服务认证类型'}>
                  <SelectInput
                    value={editor.gceAuthType}
                    disabled={saving}
                    onChange={(event) =>
                      updateEditor({ gceAuthType: event.target.value as GceAuthType })
                    }
                  >
                    <option value="service-in-gce">
                      {isEnglish ? 'Service running in GCE' : '服务运行在 GCE 中'}
                    </option>
                    <option value="service-account">
                      {isEnglish ? 'Service Account JSON file' : '服务账户 JSON 文件'}
                    </option>
                  </SelectInput>
                </Field>
                {editor.gceAuthType === 'service-account' ? (
                  <Field label={isEnglish ? 'Service Account JSON' : '服务账户 JSON'}>
                    <Textarea
                      value={editor.serviceAccountCred}
                      spellCheck={false}
                      rows={5}
                      disabled={saving}
                      placeholder={
                        isEnglish
                          ? 'Paste service account JSON (leave blank to keep existing)'
                          : '粘贴服务账户 JSON（留空保持现有值）'
                      }
                      onChange={(event) =>
                        updateEditor({ serviceAccountCred: event.target.value })
                      }
                    />
                  </Field>
                ) : null}
                <Field label="Project ID">
                  <TextInput
                    value={editor.projectId}
                    spellCheck={false}
                    disabled={saving}
                    onChange={(event) => updateEditor({ projectId: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Zone Name' : 'Zone 名称'}>
                  <TextInput
                    value={editor.zoneName}
                    spellCheck={false}
                    disabled={saving}
                    onChange={(event) => updateEditor({ zoneName: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Update Interval (sec)' : '更新间隔（秒）'}>
                  <TextInput
                    value={editor.updateInterval}
                    inputMode="numeric"
                    disabled={saving}
                    onChange={(event) =>
                      updateEditor({
                        updateInterval: event.target.value.replace(/[^\d]/g, '')
                      })
                    }
                  />
                </Field>
                <Checkbox
                  checked={editor.timeoutEnable}
                  disabled={saving}
                  onChange={(event) =>
                    updateEditor({ timeoutEnable: event.target.checked })
                  }
                  label={
                    isEnglish
                      ? 'Enable timeout when source is disconnected'
                      : '源断开时启用超时'
                  }
                />
                <Field label={isEnglish ? 'Timeout (hours)' : '超时（小时）'}>
                  <TextInput
                    value={editor.timeout}
                    inputMode="numeric"
                    disabled={!editor.timeoutEnable || saving}
                    onChange={(event) =>
                      updateEditor({ timeout: event.target.value.replace(/[^\d]/g, '') })
                    }
                  />
                </Field>
              </div>
            ) : null}

            {isVmware ? (
              <div className="vm-type-section">
                <Field label="Source">
                  <TextInput
                    value={editor.source}
                    spellCheck={false}
                    disabled={saving}
                    onChange={(event) => updateEditor({ source: event.target.value })}
                  />
                </Field>
                <Field label="Port">
                  <TextInput
                    value={editor.port}
                    inputMode="numeric"
                    disabled={saving}
                    onChange={(event) =>
                      updateEditor({ port: event.target.value.replace(/[^\d]/g, '') })
                    }
                  />
                </Field>
                <Field label={isEnglish ? 'Username' : '用户名'}>
                  <TextInput
                    value={editor.username}
                    spellCheck={false}
                    autoComplete="off"
                    disabled={saving}
                    onChange={(event) => updateEditor({ username: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Password' : '密码'}>
                  <TextInput
                    type="password"
                    value={editor.password}
                    autoComplete="new-password"
                    disabled={saving}
                    placeholder={
                      editor.isNew
                        ? undefined
                        : isEnglish
                          ? 'Leave blank to keep current password'
                          : '留空保持当前密码'
                    }
                    onChange={(event) => updateEditor({ password: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Update Interval (sec)' : '更新间隔（秒）'}>
                  <TextInput
                    value={editor.updateInterval}
                    inputMode="numeric"
                    disabled={saving}
                    onChange={(event) =>
                      updateEditor({
                        updateInterval: event.target.value.replace(/[^\d]/g, '')
                      })
                    }
                  />
                </Field>
                <Checkbox
                  checked={editor.timeoutEnable}
                  disabled={saving}
                  onChange={(event) =>
                    updateEditor({ timeoutEnable: event.target.checked })
                  }
                  label={
                    isEnglish
                      ? 'Enable timeout when source is disconnected'
                      : '源断开时启用超时'
                  }
                />
                <Field label={isEnglish ? 'Timeout (hours)' : '超时（小时）'}>
                  <TextInput
                    value={editor.timeout}
                    inputMode="numeric"
                    disabled={!editor.timeoutEnable || saving}
                    onChange={(event) =>
                      updateEditor({ timeout: event.target.value.replace(/[^\d]/g, '') })
                    }
                  />
                </Field>
              </div>
            ) : null}
          </form>
        ) : null}
      </Modal>
    </div>
  )
}
