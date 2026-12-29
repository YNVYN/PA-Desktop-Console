import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pencil, Plus, RadioReceiver, RefreshCw, Trash2 } from 'lucide-react'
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
  Button,
  Checkbox,
  EmptyState,
  Field,
  IconButton,
  Modal,
  Notice,
  PageHeader,
  Pagination,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import {
  BulkCheckbox,
  childOf,
  entryXPath,
  readText,
  setLeaf,
  setYesNo
} from './deviceMiscNative'
import './IotDhcpSyslogServerPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const DHCP_BASE = `/config/devices/entry[@name='${DEVICE_NAME}']/deviceconfig/setting/dhcp-syslog-server`
const DHCP_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'deviceconfig' },
  { key: 'setting' },
  { key: 'dhcp-syslog-server' }
]
const PROTOCOLS = ['SSL', 'TCP', 'UDP']

type DhcpRow = {
  key: string
  name: string
  entry: XmlElement
  description: string
  enabled: boolean
  ipAddress: string
  protocol: string
}

type DhcpEditor = {
  isNew: boolean
  originalName: string
  name: string
  description: string
  enabled: boolean
  ipAddress: string
  protocol: string
}

function readRow(entry: XmlElement): DhcpRow {
  const name = entry.attributes.name ?? ''
  const enabledText = childOf(entry, 'enabled')?.text?.trim().toLowerCase()
  return {
    key: name,
    name,
    entry,
    description: readText(entry, 'description'),
    enabled: enabledText === 'yes' || enabledText === 'true',
    ipAddress: readText(entry, 'ip-address'),
    protocol: readText(entry, 'protocol', 'SSL')
  }
}

function applyEditor(editor: DhcpEditor, original: XmlElement | null, name: string): XmlElement {
  const entry = original ? cloneElement(original) : emptyElement('entry', { name })
  entry.attributes = { ...entry.attributes, name }
  setLeaf(entry, 'description', editor.description)
  setYesNo(entry, 'enabled', editor.enabled)
  setLeaf(entry, 'ip-address', editor.ipAddress)
  setLeaf(entry, 'protocol', editor.protocol)
  return entry
}

export function IotDhcpSyslogServerPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'

  const [entries, setEntries] = useState<DhcpRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [editor, setEditor] = useState<DhcpEditor | null>(null)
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
        const result = await unwrap(
          window.pa.executeRawApi({ action: 'get', xpath: DHCP_BASE })
        )
        if (cancelled) return
        const node = parseConfigResponse(result.raw, DHCP_STEPS)
        setEntries(
          (node?.children ?? [])
            .filter(
              (child): child is XmlElement =>
                child.tag === 'entry' && Boolean(child.attributes.name)
            )
            .map(readRow)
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
  }, [reloadKey])

  const rows = useMemo(
    () =>
      [...entries].sort((left, right) =>
        left.name.localeCompare(right.name, undefined, { numeric: true })
      ),
    [entries]
  )
  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, '')
  const selectedRows = useMemo(
    () => rows.filter((row) => selected.has(row.key)),
    [rows, selected]
  )

  const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.key))
  const someSelected = rows.some((row) => selected.has(row.key))
  const pageSelected =
    pageItems.length > 0 && pageItems.every((row) => selected.has(row.key))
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
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      description: '',
      enabled: false,
      ipAddress: '',
      protocol: 'SSL'
    })
    setFormError('')
  }

  const openEdit = (row: DhcpRow): void => {
    setEditor({
      isNew: false,
      originalName: row.name,
      name: row.name,
      description: row.description,
      enabled: row.enabled,
      ipAddress: row.ipAddress,
      protocol: row.protocol
    })
    setFormError('')
  }

  const updateEditor = (patch: Partial<DhcpEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
  }

  const validate = (name: string): string => {
    if (!name) return isEnglish ? 'Name is required.' : '名称为必填项。'
    if (name.length > 63)
      return isEnglish ? 'Name must be at most 63 characters.' : '名称最多 63 个字符。'
    if (
      entries.some(
        (entry) =>
          entry.name === name &&
          (editor?.isNew || name !== editor?.originalName)
      )
    ) {
      return isEnglish
        ? `An entry named “${name}” already exists.`
        : `已存在名为“${name}”的条目。`
    }
    if (editor && editor.description.length > 255) {
      return isEnglish
        ? 'Description must be at most 255 characters.'
        : '描述最多 255 个字符。'
    }
    if (editor && editor.ipAddress.length > 255) {
      return isEnglish
        ? 'IP Address must be at most 255 characters.'
        : 'IP 地址最多 255 个字符。'
    }
    return ''
  }

  const save = async (): Promise<void> => {
    if (!editor || saving) return
    const name = editor.isNew ? editor.name.trim() : editor.originalName.trim()
    const validation = validate(name)
    if (validation) {
      setFormError(validation)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const original = editor.isNew
        ? null
        : entries.find((entry) => entry.name === editor.originalName)?.entry ?? null
      const entry = applyEditor(editor, original, name)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: DHCP_BASE, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: entryXPath(DHCP_BASE, editor.originalName),
                element: serializeElement(entry)
              }
        )
      )
      setEditor(null)
      notify(
        isEnglish
          ? 'Configuration saved to the candidate configuration.'
          : '配置已保存到候选配置（尚未提交）。',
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
      title: isEnglish ? 'Delete' : '删除',
      message: isEnglish
        ? `Delete ${selectedRows.length} selected entr${selectedRows.length === 1 ? 'y' : 'ies'}?`
        : `确定删除选中的 ${selectedRows.length} 个条目吗？`,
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
            xpath: entryXPath(DHCP_BASE, row.name)
          })
        )
      }
      setSelected(new Set())
      notify(
        isEnglish
          ? 'Deleted from candidate configuration.'
          : '已从候选配置删除。',
        'success'
      )
      reload()
    } catch (removeError) {
      notify(messageOf(removeError), 'error')
    } finally {
      setDeleting(false)
    }
  }

  const submitEditor = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const closeEditor = (): void => {
    setEditor(null)
    setFormError('')
  }

  const loadingState = loading && entries.length === 0 && !error

  return (
    <div className="page dhcp-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > IoT Security' : '设备 > 物联网安全'}
        title={isEnglish ? 'DHCP Server Log Ingestion' : 'DHCP 服务器日志提取'}
        description={
          isEnglish
            ? 'Configure the DHCP servers whose syslog messages are ingested for IoT Security device discovery.'
            : '配置用于 IoT Security 设备发现的 DHCP 服务器及其系统日志。'
        }
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
            onClick={reload}
            disabled={loading}
          >
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load: ' : '读取失败：'}
          {error}
          <button type="button" className="text-link dhcp-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel dhcp-panel">
        <div className="panel-toolbar dhcp-toolbar">
          <div className="dhcp-section-heading">
            <span className="dhcp-section-icon">
              <RadioReceiver size={17} />
            </span>
            <div>
              <strong>{isEnglish ? 'DHCP Servers' : 'DHCP 服务器'}</strong>
              <span>
                {isEnglish ? `${total} server(s)` : `共 ${total} 个服务器`}
              </span>
            </div>
          </div>
          <div className="toolbar-meta dhcp-toolbar-meta">
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={offline}
            >
              {isEnglish ? 'Add' : '添加'}
            </Button>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<RadioReceiver size={26} />}
            title={
              isEnglish ? 'No DHCP servers configured' : '还没有配置 DHCP 服务器'
            }
            description={
              isEnglish
                ? 'Add a DHCP server to ingest its syslog messages for IoT Security.'
                : '添加 DHCP 服务器，将其系统日志用于 IoT Security 设备发现。'
            }
            action={
              <Button
                variant="primary"
                icon={<Plus size={16} />}
                onClick={openCreate}
                disabled={offline}
              >
                {isEnglish ? 'Add' : '添加'}
              </Button>
            }
          />
        ) : (
          <>
            <div className="bulk-bar">
              <BulkCheckbox
                checked={allSelected}
                indeterminate={someSelected && !allSelected}
                disabled={offline || deleting}
                label={
                  isEnglish
                    ? `Select all (${rows.length})`
                    : `全选（${rows.length}）`
                }
                ariaLabel={isEnglish ? 'Select all DHCP servers' : '全选 DHCP 服务器'}
                onChange={setFilteredSelected}
              />
              <span className="bulk-count">
                {isEnglish
                  ? `${selected.size} selected`
                  : `已选 ${selected.size} 项`}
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
              <table className="data-table bulk-table dhcp-table">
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
                    <th style={{ width: '23%' }}>{isEnglish ? 'Name' : '名称'}</th>
                    <th style={{ width: '20%' }}>{isEnglish ? 'Address' : '地址'}</th>
                    <th style={{ width: '10%' }}>{isEnglish ? 'Enabled' : '已启用'}</th>
                    <th style={{ width: '10%' }}>{isEnglish ? 'Type' : '类型'}</th>
                    <th style={{ width: '9%' }}>{isEnglish ? 'Port' : '端口'}</th>
                    <th style={{ width: '10%' }}>{isEnglish ? 'Status' : '状态'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.key} className={selected.has(row.key) ? 'bulk-row-selected' : undefined}>
                      <td className="bulk-select-col" onClick={(event) => event.stopPropagation()}>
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
                        {row.description ? (
                          <span className="cell-sub" title={row.description}>
                            {row.description}
                          </span>
                        ) : null}
                      </td>
                      <td>{row.ipAddress || '—'}</td>
                      <td>
                        <Checkbox
                          checked={row.enabled}
                          disabled
                          readOnly
                          aria-label={isEnglish ? 'Enabled' : '已启用'}
                        />
                      </td>
                      <td>{row.protocol || '—'}</td>
                      <td className="muted">—</td>
                      <td className="muted">—</td>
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
        title={isEnglish ? 'DHCP Server' : 'DHCP 服务器'}
        width={500}
        onClose={closeEditor}
        footer={
          <>
            <Button onClick={closeEditor} disabled={saving}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="dhcp-editor-form"
              loading={saving}
              disabled={saving || offline || !editor}
            >
              {isEnglish ? 'Save' : '保存'}
            </Button>
          </>
        }
      >
        {editor ? (
          <form id="dhcp-editor-form" className="form-stack" onSubmit={submitEditor}>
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
            <Field label={isEnglish ? 'IP Address' : 'IP 地址'}>
              <TextInput
                value={editor.ipAddress}
                maxLength={255}
                placeholder="192.168.1.10"
                spellCheck={false}
                disabled={saving}
                onChange={(event) => updateEditor({ ipAddress: event.target.value })}
              />
            </Field>
            <Field label={isEnglish ? 'Protocol' : '协议'}>
              <SelectInput
                value={editor.protocol}
                disabled={saving}
                onChange={(event) => updateEditor({ protocol: event.target.value })}
              >
                <option value="">{isEnglish ? 'None' : '无'}</option>
                {PROTOCOLS.map((protocol) => (
                  <option key={protocol} value={protocol}>
                    {protocol}
                  </option>
                ))}
              </SelectInput>
            </Field>
          </form>
        ) : null}
      </Modal>
    </div>
  )
}
