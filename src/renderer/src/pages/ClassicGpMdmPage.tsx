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
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicNetworkGeneric.css'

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

export function ClassicGpMdmPage(): JSX.Element {
  const { offline, language, session, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/global-protect/global-protect-mdm`
  const steps = useMemo<PathStep[]>(() => [
    { key: 'devices' },
    { key: 'entry', name: DEVICE_NAME },
    { key: 'vsys' },
    { key: 'entry', name: vsysName },
    { key: 'global-protect' },
    { key: 'global-protect-mdm' }
  ], [vsysName])

  const [rows, setRows] = useState<MdmRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<MdmEditor | null>(null)
  const [saving, setSaving] = useState(false)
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
        setRows((node?.children ?? [])
          .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
          .map(readRow)
          .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true })))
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
        fetchNames('/config/predefined/trusted-root-ca', [{ key: 'predefined' }, { key: 'trusted-root-ca' }]),
        fetchNames('/config/shared/certificate', [{ key: 'shared' }, { key: 'certificate' }])
      ])
      if (cancelled) return
      setCertificateOptions([...new Set([...vsysCerts, ...sharedCerts])].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
      setRootCaOptions([...new Set([...trustedRoots, ...sharedTrustedRoots])].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
    })()
    return () => {
      cancelled = true
    }
  }, [fetchNames, vsysName])

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter((row) => !needle || [row.name, row.host, row.clientCertificate, ...row.rootCas].join(' ').toLowerCase().includes(needle))
  }, [query, rows])

  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => {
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
    setEditor((current) => current ? { ...current, ...patch } : current)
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
      setFormError(isEnglish ? 'Use up to 31 letters, numbers, dots, underscores, or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'An MDM server with this name already exists.' : '已存在同名 MDM 服务器。')
      return
    }
    if (!host) {
      setFormError(isEnglish ? 'Enter the MDM server address.' : '请输入 MDM 服务器地址。')
      return
    }
    if (host.length > 255) {
      setFormError(isEnglish ? 'The server address can be up to 255 characters.' : '服务器地址最多 255 个字符。')
      return
    }
    const portNumber = Number(port)
    if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
      setFormError(isEnglish ? 'Connection port must be 1–65535.' : '连接端口必须是 1–65535 的整数。')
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
      if (rootCas.length > 0) {
        const node = existingRootCa ? cloneElement(existingRootCa) : emptyElement('root-ca')
        const members = node.children.filter((child) => child.tag !== 'member')
        node.children = [...members, ...rootCas.map((item) => {
          const member = emptyElement('member')
          member.text = item
          return member
        })]
        updated.children.push(node)
      }
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(updated) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${escapePredicate(editor.originalName)}']`, element: serializeElement(updated) }))
      notify(editor.isNew
        ? isEnglish ? `MDM server “${name}” created (not yet committed).` : `已创建 MDM 服务器“${name}”（尚未提交）。`
        : isEnglish ? `MDM server “${name}” saved (not yet committed).` : `已保存 MDM 服务器“${name}”（尚未提交）。`, 'success')
      setEditor(null)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const deleteSelected = async (): Promise<void> => {
    if (offline || !hasSelection) return
    const ok = await confirm({
      title: isEnglish ? 'Delete MDM Server' : '删除 MDM 服务器',
      message: selectedRows.length === 1
        ? isEnglish ? `Delete MDM server “${selectedRows[0].name}”?` : `确定删除 MDM 服务器“${selectedRows[0].name}”吗？`
        : isEnglish ? `Delete ${selectedRows.length} selected MDM servers?` : `确定删除选中的 ${selectedRows.length} 个 MDM 服务器吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${escapePredicate(row.name)}']` }))
      }
      notify(isEnglish ? `${selectedRows.length} MDM server(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个 MDM 服务器（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Status', 'Server', 'Client Certificate', 'Trusted Root CA']
    const lines = rows.map((row) => [
      row.name,
      row.disabled ? 'Disabled' : 'Enabled',
      row.host,
      row.clientCertificate || 'None',
      row.rootCas.join('; ')
    ].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'mdm-servers.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const yes = isEnglish ? 'Enabled' : '已启用'
  const no = isEnglish ? 'Disabled' : '已禁用'

  const columns = [
    {
      key: 'name',
      label: isEnglish ? 'NAME' : '名称',
      width: 200,
      render: (row: MdmRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button>
    },
    {
      key: 'status',
      label: isEnglish ? 'STATUS' : '状态',
      width: 120,
      render: (row: MdmRow) => <span className={`cwui-mdm-status ${row.disabled ? 'is-disabled' : 'is-enabled'}`}>{row.disabled ? no : yes}</span>
    },
    {
      key: 'server',
      label: isEnglish ? 'SERVER' : '服务器',
      width: 300,
      render: (row: MdmRow) => row.host
    },
    {
      key: 'certificate',
      label: isEnglish ? 'CLIENT CERTIFICATE' : '客户端证书',
      width: 220,
      render: (row: MdmRow) => row.clientCertificate || (isEnglish ? 'None' : '无')
    }
  ]

  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  const toggleRootCa = (index: number, checked: boolean): void => {
    setRootCaSelected((current) => checked ? [...new Set([...current, index])] : current.filter((item) => item !== index))
  }

  const updateRootCa = (index: number, value: string): void => {
    if (!editor) return
    updateEditor({ rootCas: editor.rootCas.map((item, itemIndex) => itemIndex === index ? value : item) })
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

  return (
    <div className="cwui-page cwui-mdm-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：MDM 编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load MDM servers: ' : 'MDM 读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={filteredRows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid
        groups={[{ columns }]}
        rows={filteredRows}
        rowKey={(row) => row.name}
        selectedKeys={selectedKeys}
        onSelectKeys={setSelectedKeys}
        loading={loading}
        isEnglish={isEnglish}
      />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'MDM' : 'MDM'}
          isEnglish={isEnglish}
          onCancel={closeEditor}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
          width={700}
        >
          <div className="cwui-form cwui-mdm-dialog">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-mdm-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={MAX_NAME} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <fieldset className="cwui-fieldset">
              <legend>{isEnglish ? 'Connection Settings' : '连接设置'}</legend>
              <CwFormRow label={isEnglish ? 'Server' : '服务器'}>
                <input id="cw-mdm-host" className={`cwui-input ${!editor.host.trim() ? 'is-invalid' : ''}`} value={editor.host} maxLength={255} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ host: event.target.value })} />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Connection Port' : '连接端口'}>
                <input id="cw-mdm-port" className="cwui-input" value={editor.port} inputMode="numeric" maxLength={5} spellCheck={false} onChange={(event) => updateEditor({ port: event.target.value.replace(/[^\d]/g, '') })} />
              </CwFormRow>
              <CwFormRow label={isEnglish ? 'Client Certificate' : '客户端证书'}>
                <select id="cw-mdm-certificate" className="cwui-select" value={editor.clientCertificate} onChange={(event) => updateEditor({ clientCertificate: event.target.value })}>
                  <option value="">{isEnglish ? 'None' : '无'}</option>
                  {editor.clientCertificate && !certificateOptions.includes(editor.clientCertificate) ? <option value={editor.clientCertificate}>{editor.clientCertificate}</option> : null}
                  {certificateOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </CwFormRow>
              <div className="cwui-mdm-rootca-wrap">
                <table className="cwui-auth-grid cwui-mdm-rootca-grid">
                  <thead>
                    <tr>
                      <th>
                        <input
                          type="checkbox"
                          aria-label={isEnglish ? 'Select all trusted root CAs' : '选择全部受信任根 CA'}
                          checked={editor.rootCas.length > 0 && rootCaSelected.length === editor.rootCas.length}
                          onChange={(event) => setRootCaSelected(event.target.checked ? editor.rootCas.map((_, index) => index) : [])}
                        />
                      </th>
                      <th>{isEnglish ? 'TRUSTED ROOT CA' : '受信任根 CA'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {editor.rootCas.length === 0 ? (
                      <tr><td colSpan={2} className="cwui-auth-empty" /></tr>
                    ) : editor.rootCas.map((name, index) => (
                      <tr key={`mdm-ca-${index}`}>
                        <td><input type="checkbox" checked={rootCaSelected.includes(index)} aria-label={isEnglish ? `Select trusted root CA ${index + 1}` : `选择受信任根 CA ${index + 1}`} onChange={(event) => toggleRootCa(index, event.target.checked)} /></td>
                        <td><input className="cwui-input" list="cw-mdm-ca-list" value={name} spellCheck={false} aria-label={isEnglish ? `Trusted root CA ${index + 1}` : `受信任根 CA ${index + 1}`} onChange={(event) => updateRootCa(index, event.target.value)} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <datalist id="cw-mdm-ca-list">{rootCaOptions.map((name) => <option key={name} value={name} />)}</datalist>
                <div className="cwui-mdm-rootca-toolbar">
                  <button type="button" className="cwui-btn" onClick={addRootCa}><CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}</button>
                  <button type="button" className="cwui-btn" onClick={removeRootCa} disabled={rootCaSelected.length === 0}><CircleMinus size={12} />{isEnglish ? 'Delete' : '删除'}</button>
                </div>
              </div>
            </fieldset>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
