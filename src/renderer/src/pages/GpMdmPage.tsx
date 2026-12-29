import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleMinus,
  CirclePlus,
  FileDown,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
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
import { usePagedList } from '../lib/use-paged-list'
import {
  Badge,
  Button,
  Checkbox,
  DatalistInput,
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
  TextInput
} from '../components/ui'
import './GpMdmPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const MAX_NAME = 31

type MdmRow = {
  entry: XmlElement
  name: string
  disabled: boolean
  host: string
  port: string
  clientCertificate: string
  rootCas: string[]
}

type MdmEditor = {
  isNew: boolean
  originalName: string
  name: string
  host: string
  port: string
  clientCertificate: string
  rootCas: string[]
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function setLeaf(parent: XmlElement, tag: string, value: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  if (value) {
    const node = emptyElement(tag)
    node.text = value
    parent.children.push(node)
  }
}

function readRow(entry: XmlElement): MdmRow {
  const rootCa = childOf(entry, 'root-ca')
  return {
    entry,
    name: entry.attributes.name ?? '',
    disabled: readText(entry, 'disabled', 'no') === 'yes',
    host: readText(entry, 'host'),
    port: readText(entry, 'port', '5008'),
    clientCertificate: readText(entry, 'client-certificate'),
    rootCas: (rootCa?.children ?? [])
      .filter((child) => child.tag === 'member')
      .map((child) => (child.text || child.attributes.name || '').trim())
      .filter(Boolean)
  }
}

function escapePredicate(value: string): string {
  return value.replace(/'/g, '&apos;')
}

export function GpMdmPage(): JSX.Element {
  const { offline, language, session, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/global-protect/global-protect-mdm`
  const steps = useMemo<PathStep[]>(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'global-protect' },
      { key: 'global-protect-mdm' }
    ],
    [vsysName]
  )

  const [rows, setRows] = useState<MdmRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<MdmEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [formError, setFormError] = useState('')
  const [rootCaSelected, setRootCaSelected] = useState<number[]>([])
  const [certificateOptions, setCertificateOptions] = useState<string[]>([])
  const [rootCaOptions, setRootCaOptions] = useState<string[]>([])

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  const fetchNames = useCallback(async (xpath: string, pathSteps: PathStep[]): Promise<string[]> => {
    try {
      const response = await window.pa.executeRawApi({ action: 'get', xpath })
      if (!response.ok) return []
      const node = parseConfigResponse(response.data.raw, pathSteps)
      return (node?.children ?? [])
        .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
        .map((child) => child.attributes.name ?? '')
    } catch {
      return []
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const configuration = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
        if (cancelled) return
        const node = parseConfigResponse(configuration.raw, steps)
        setRows(
          (node?.children ?? [])
            .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
            .map(readRow)
            .sort((left, right) =>
              left.name.localeCompare(right.name, undefined, { numeric: true })
            )
        )
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setRows([])
        else {
          setError(messageOf(loadError))
          setRows([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [baseXPath, steps, reloadKey])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const [vsysCerts, sharedCerts, trustedRoots, sharedTrustedRoots] = await Promise.all([
        fetchNames(`/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/certificate`, [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'vsys' },
          { key: 'entry', name: vsysName },
          { key: 'certificate' }
        ]),
        fetchNames('/config/shared/certificate', [{ key: 'shared' }, { key: 'certificate' }]),
        fetchNames('/config/predefined/trusted-root-ca', [
          { key: 'predefined' },
          { key: 'trusted-root-ca' }
        ]),
        fetchNames('/config/shared/certificate', [{ key: 'shared' }, { key: 'certificate' }])
      ])
      if (cancelled) return
      setCertificateOptions(
        [...new Set([...vsysCerts, ...sharedCerts])].sort((left, right) =>
          left.localeCompare(right, undefined, { numeric: true })
        )
      )
      setRootCaOptions(
        [...new Set([...trustedRoots, ...sharedTrustedRoots])].sort((left, right) =>
          left.localeCompare(right, undefined, { numeric: true })
        )
      )
    })()
    return () => {
      cancelled = true
    }
  }, [fetchNames, vsysName])

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter(
      (row) =>
        !needle ||
        [row.name, row.host, row.clientCertificate, ...row.rootCas]
          .join(' ')
          .toLowerCase()
          .includes(needle)
    )
  }, [query, rows])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filteredRows, query)

  const openCreate = (): void => {
    if (offline) return
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      host: '',
      port: '5008',
      clientCertificate: '',
      rootCas: [],
      entry: null
    })
    setRootCaSelected([])
    setFormError('')
  }

  const openEdit = (row: MdmRow): void => {
    if (offline) return
    setEditor({
      isNew: false,
      originalName: row.name,
      name: row.name,
      host: row.host,
      port: row.port || '5008',
      clientCertificate: row.clientCertificate,
      rootCas: [...row.rootCas],
      entry: cloneElement(row.entry)
    })
    setRootCaSelected([])
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }

  const updateEditor = (patch: Partial<MdmEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    const host = editor.host.trim()
    const port = editor.port.trim()
    const rootCas = editor.rootCas.map((item) => item.trim()).filter(Boolean)
    if (!name) {
      setFormError(isEnglish ? 'Enter an MDM server name.' : '请输入 MDM 服务器名称。')
      return
    }
    if (name.length > MAX_NAME || !/^[A-Za-z0-9._-]+$/.test(name)) {
      setFormError(
        isEnglish
          ? 'Use up to 31 letters, numbers, dots, underscores, or hyphens.'
          : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
      )
      return
    }
    if (editor.isNew && rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(
        isEnglish ? 'An MDM server with this name already exists.' : '已存在同名 MDM 服务器。'
      )
      return
    }
    if (!host) {
      setFormError(isEnglish ? 'Enter the MDM server address.' : '请输入 MDM 服务器地址。')
      return
    }
    if (host.length > 255) {
      setFormError(
        isEnglish
          ? 'The server address can be up to 255 characters.'
          : '服务器地址最多 255 个字符。'
      )
      return
    }
    const portNumber = Number(port)
    if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
      setFormError(
        isEnglish ? 'Connection port must be 1–65535.' : '连接端口必须是 1–65535 的整数。'
      )
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const updated = editor.isNew
        ? emptyElement('entry', { name })
        : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
      updated.attributes.name = name
      setLeaf(updated, 'host', host)
      setLeaf(updated, 'port', String(portNumber))
      setLeaf(updated, 'client-certificate', editor.clientCertificate)
      const existingRootCa = childOf(updated, 'root-ca')
      updated.children = updated.children.filter((child) => child.tag !== 'root-ca')
      const hasUnknownRootCa = Boolean(
        existingRootCa?.children.some((child) => child.tag !== 'member') ||
          (existingRootCa && Object.keys(existingRootCa.attributes).length > 0)
      )
      if (rootCas.length > 0 || hasUnknownRootCa) {
        const node = existingRootCa ? cloneElement(existingRootCa) : emptyElement('root-ca')
        node.children = node.children.filter((child) => child.tag !== 'member')
        node.children.push(
          ...rootCas.map((item) => {
            const member = emptyElement('member')
            member.text = item
            return member
          })
        )
        updated.children.push(node)
      }
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(updated) }
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${escapePredicate(editor.originalName)}']`,
                element: serializeElement(updated)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `MDM server “${name}” created (not yet committed).`
            : `已创建 MDM 服务器“${name}”（尚未提交）。`
          : isEnglish
            ? `MDM server “${name}” saved (not yet committed).`
            : `已保存 MDM 服务器“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const deleteRow = async (row: MdmRow): Promise<void> => {
    if (offline || deleting) return
    const ok = await confirm({
      title: isEnglish ? 'Delete MDM Server' : '删除 MDM 服务器',
      message: isEnglish
        ? `Delete MDM server “${row.name}”?`
        : `确定删除 MDM 服务器“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    setDeleting(true)
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${baseXPath}/entry[@name='${escapePredicate(row.name)}']`
        })
      )
      notify(
        isEnglish
          ? `MDM server “${row.name}” deleted (not yet committed).`
          : `已删除 MDM 服务器“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(
        `${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`,
        'error'
      )
    } finally {
      setDeleting(false)
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Status', 'Server', 'Client Certificate', 'Trusted Root CA']
    const lines = rows.map((row) =>
      [
        row.name,
        row.disabled ? 'Disabled' : 'Enabled',
        row.host,
        row.clientCertificate || 'None',
        row.rootCas.join('; ')
      ]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'mdm-servers.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const toggleRootCa = (index: number, checked: boolean): void => {
    setRootCaSelected((current) =>
      checked ? [...new Set([...current, index])] : current.filter((item) => item !== index)
    )
  }

  const updateRootCa = (index: number, value: string): void => {
    if (!editor) return
    updateEditor({
      rootCas: editor.rootCas.map((item, itemIndex) => (itemIndex === index ? value : item))
    })
  }

  const addRootCa = (): void => {
    if (!editor) return
    updateEditor({ rootCas: [...editor.rootCas, ''] })
    setRootCaSelected([])
  }

  const removeRootCa = (): void => {
    if (!editor || rootCaSelected.length === 0) return
    updateEditor({ rootCas: editor.rootCas.filter((_, index) => !rootCaSelected.includes(index)) })
    setRootCaSelected([])
  }

  const submitEditor = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const loadingState = loading && rows.length === 0 && !error
  const allRootCasSelected =
    Boolean(editor?.rootCas.length) && rootCaSelected.length === editor?.rootCas.length

  return (
    <div className="page gp-mdm-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > GlobalProtect > MDM' : '网络 > GlobalProtect > MDM'}
        title="MDM"
        description={
          isEnglish
            ? 'Mobile device management servers used by GlobalProtect endpoints. Changes are written to the candidate configuration and take effect after commit.'
            : 'GlobalProtect 终端使用的移动设备管理服务器。修改写入候选配置，提交后生效。'
        }
        actions={
          <>
            <Button
              variant="secondary"
              icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
              onClick={reload}
              disabled={loading}
            >
              {isEnglish ? 'Refresh' : '刷新'}
            </Button>
            <Button
              variant="secondary"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={rows.length === 0}
            >
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={offline || loading}
            >
              {isEnglish ? 'Add MDM Server' : '添加 MDM 服务器'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：MDM 编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load MDM servers: ' : 'MDM 读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link gp-mdm-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish
                ? 'Search name, server, certificate or trusted root CA...'
                : '搜索名称、服务器、证书或受信任根 CA...'
            }
          />
          <div className="toolbar-meta">
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${total} matched` : `筛选出 ${total} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${rows.length} total` : `共 ${rows.length} 条`}</span>
            )}
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : filteredRows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Smartphone size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching MDM servers'
                  : '没有匹配的 MDM 服务器'
                : isEnglish
                  ? 'No MDM servers yet'
                  : '还没有 MDM 服务器'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Add a mobile device management server, then choose its client certificate and trusted root CAs.'
                  : '添加移动设备管理服务器，并设置客户端证书与受信任根 CA。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={15} />}
                  onClick={openCreate}
                  disabled={offline}
                >
                  {isEnglish ? 'Add MDM Server' : '添加 MDM 服务器'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table gp-mdm-table">
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Name' : '名称'}</th>
                    <th>{isEnglish ? 'Status' : '状态'}</th>
                    <th>{isEnglish ? 'Server' : '服务器'}</th>
                    <th>{isEnglish ? 'Client Certificate' : '客户端证书'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.name}>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          title={row.name}
                          onClick={() => openEdit(row)}
                          disabled={offline}
                        >
                          {row.name}
                        </button>
                      </td>
                      <td>
                        <Badge tone={row.disabled ? 'neutral' : 'green'}>
                          {row.disabled
                            ? isEnglish
                              ? 'Disabled'
                              : '已禁用'
                            : isEnglish
                              ? 'Enabled'
                              : '已启用'}
                        </Badge>
                      </td>
                      <td>{row.host || '—'}</td>
                      <td>{row.clientCertificate || (isEnglish ? 'None' : '无')}</td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? 'Edit' : '编辑'}
                            onClick={() => openEdit(row)}
                            disabled={offline}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? 'Delete' : '删除'}
                            tone="danger"
                            onClick={() => void deleteRow(row)}
                            disabled={offline || deleting}
                          >
                            <Trash2 size={16} />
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
          editor
            ? editor.isNew
              ? isEnglish
                ? 'Add MDM Server'
                : '添加 MDM 服务器'
              : isEnglish
                ? 'Edit MDM Server'
                : '编辑 MDM 服务器'
            : ''
        }
        onClose={closeEditor}
        width={720}
        footer={
          <>
            <Button variant="secondary" onClick={closeEditor} disabled={saving}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="gp-mdm-form"
              loading={saving}
              disabled={!editor || saving || offline}
            >
              {isEnglish ? 'Save' : '保存'}
            </Button>
          </>
        }
      >
        {editor ? (
          <form id="gp-mdm-form" className="form-stack" onSubmit={submitEditor}>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <Field label={isEnglish ? 'Name' : '名称'} required htmlFor="gp-mdm-name">
              <TextInput
                id="gp-mdm-name"
                value={editor.name}
                disabled={!editor.isNew || saving}
                maxLength={MAX_NAME}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </Field>
            <section className="gp-mdm-section">
              <div className="form-section-title">
                {isEnglish ? 'Connection Settings' : '连接设置'}
              </div>
              <div className="form-grid-2">
                <Field label={isEnglish ? 'Server' : '服务器'} required htmlFor="gp-mdm-host">
                  <TextInput
                    id="gp-mdm-host"
                    value={editor.host}
                    maxLength={255}
                    spellCheck={false}
                    autoComplete="off"
                    disabled={saving}
                    onChange={(event) => updateEditor({ host: event.target.value })}
                  />
                </Field>
                <Field
                  label={isEnglish ? 'Connection Port' : '连接端口'}
                  required
                  htmlFor="gp-mdm-port"
                >
                  <TextInput
                    id="gp-mdm-port"
                    value={editor.port}
                    inputMode="numeric"
                    maxLength={5}
                    spellCheck={false}
                    autoComplete="off"
                    disabled={saving}
                    onChange={(event) =>
                      updateEditor({ port: event.target.value.replace(/[^\d]/g, '') })
                    }
                  />
                </Field>
              </div>
              <Field
                label={isEnglish ? 'Client Certificate' : '客户端证书'}
                htmlFor="gp-mdm-certificate"
              >
                <SelectInput
                  id="gp-mdm-certificate"
                  value={editor.clientCertificate}
                  disabled={saving}
                  onChange={(event) => updateEditor({ clientCertificate: event.target.value })}
                >
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {editor.clientCertificate &&
                  !certificateOptions.includes(editor.clientCertificate) ? (
                    <option value={editor.clientCertificate}>{editor.clientCertificate}</option>
                  ) : null}
                  {certificateOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </SelectInput>
              </Field>
            </section>

            <Field label={isEnglish ? 'Trusted Root CA' : '受信任根 CA'}>
              <div className="gp-mdm-rootca">
                <div className="table-wrap gp-mdm-rootca-wrap">
                  <table className="data-table gp-mdm-rootca-table">
                    <thead>
                      <tr>
                        <th className="gp-mdm-check-col">
                          <Checkbox
                            aria-label={
                              isEnglish ? 'Select all trusted root CAs' : '选择全部受信任根 CA'
                            }
                            checked={allRootCasSelected}
                            disabled={saving || editor.rootCas.length === 0}
                            onChange={(event) =>
                              setRootCaSelected(
                                event.target.checked
                                  ? editor.rootCas.map((_, index) => index)
                                  : []
                              )
                            }
                          />
                        </th>
                        <th>{isEnglish ? 'Trusted Root CA' : '受信任根 CA'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {editor.rootCas.length === 0 ? (
                        <tr>
                          <td colSpan={2} className="gp-mdm-empty-cell">
                            {isEnglish
                              ? 'No trusted root CAs selected.'
                              : '尚未选择受信任根 CA。'}
                          </td>
                        </tr>
                      ) : (
                        editor.rootCas.map((name, index) => (
                          <tr key={`gp-mdm-ca-${index}`}>
                            <td className="gp-mdm-check-col">
                              <Checkbox
                                aria-label={
                                  isEnglish
                                    ? `Select trusted root CA ${index + 1}`
                                    : `选择受信任根 CA ${index + 1}`
                                }
                                checked={rootCaSelected.includes(index)}
                                disabled={saving}
                                onChange={(event) => toggleRootCa(index, event.target.checked)}
                              />
                            </td>
                            <td>
                              <DatalistInput
                                options={rootCaOptions}
                                listId={`gp-mdm-ca-list-${index}`}
                                value={name}
                                spellCheck={false}
                                disabled={saving}
                                aria-label={
                                  isEnglish
                                    ? `Trusted root CA ${index + 1}`
                                    : `受信任根 CA ${index + 1}`
                                }
                                onChange={(event) => updateRootCa(index, event.target.value)}
                              />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="gp-mdm-rootca-toolbar">
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<CirclePlus size={14} />}
                    onClick={addRootCa}
                    disabled={saving}
                  >
                    {isEnglish ? 'Add' : '添加'}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<CircleMinus size={14} />}
                    onClick={removeRootCa}
                    disabled={saving || rootCaSelected.length === 0}
                  >
                    {isEnglish ? 'Delete' : '删除'}
                  </Button>
                </div>
              </div>
            </Field>
          </form>
        ) : null}
      </Modal>
    </div>
  )
}
