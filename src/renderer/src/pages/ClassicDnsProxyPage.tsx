import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, RefreshCw, X } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import {
  applyEditor,
  defaultEditor,
  dnsProxyBaseXPath,
  readEditor,
  validateDnsProxy,
  type DnsProxyEditor,
  type DnsProxyLocation,
  type DnsProxyRuleDraft,
  type DnsProxyStaticDraft
} from './DnsProxyPage'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar,
  CwTagInput
} from './classic/CwKit'
import './classic/cwui.css'
import './DnsProxyPage.css'
import './classic-network-detail.css'

const DEVICE_NAME = 'localhost.localdomain'
const VSYS_NAME = 'vsys1'
const ROOT = `/config/devices/entry[@name='${DEVICE_NAME}']`
const SHARED_BASE = `${ROOT}/network/dns-proxy`
const VSYS_BASE = `${ROOT}/vsys/entry[@name='${VSYS_NAME}']/dns-proxy`
const SHARED_STEPS: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'dns-proxy' }]
const VSYS_STEPS: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: VSYS_NAME }, { key: 'dns-proxy' }]
const INTERFACE_STEPS: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'network' }, { key: 'interface' }]
const IMPORT_STEPS: PathStep[] = [
  { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: VSYS_NAME },
  { key: 'import' }, { key: 'network' }, { key: 'interface' }
]
const PROFILE_STEPS: PathStep[] = [
  { key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: VSYS_NAME },
  { key: 'server-profile' }, { key: 'dns' }
]

const INTERFACE_CONTAINERS = new Set(['ethernet', 'aggregate-ethernet', 'vlan', 'loopback', 'tunnel', 'sdwan', 'cellular'])

interface Row {
  key: string
  name: string
  location: DnsProxyLocation
  entry: XmlElement
  data: ReturnType<typeof readEditor>
}

interface LoadedEntries {
  rows: Row[]
  interfaceNames: string[]
  vsysInterfaces: string[]
  serverProfiles: string[]
}

function entriesFromNode(node: XmlElement | null): XmlElement[] {
  return (node?.children ?? []).filter(
    (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
  )
}

function collectInterfaceNames(tree: XmlElement | null): string[] {
  const names: string[] = []
  const walk = (node: XmlElement): void => {
    for (const child of node.children) {
      if (child.tag === 'entry' && child.attributes.name) {
        names.push(child.attributes.name)
        continue
      }
      if (INTERFACE_CONTAINERS.has(child.tag) || child.tag === 'units') walk(child)
    }
  }
  if (tree) walk(tree)
  return [...new Set(names)].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
}

function nextKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function ClassicDnsProxyPage(): JSX.Element {
  const { offline, language, notify, confirm, snapshot } = useApp()
  const isEnglish = language === 'en'
  const multiVsys = Boolean(snapshot.info?.multiVsys)
  const [rows, setRows] = useState<Row[]>([])
  const [interfaceNames, setInterfaceNames] = useState<string[]>([])
  const [vsysInterfaces, setVsysInterfaces] = useState<string[]>([])
  const [serverProfiles, setServerProfiles] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<DnsProxyEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [dialogTab, setDialogTab] = useState<'rules' | 'static' | 'advanced'>('rules')
  const [interfaceDraft, setInterfaceDraft] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const missingAsEmpty = (errorValue: unknown) => {
          if (isMissingNodeError(errorValue)) return { raw: '' } as { raw: string }
          throw errorValue
        }
        const [sharedResult, vsysResult, ifResult, importResult, profileResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: SHARED_BASE })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: VSYS_BASE })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${ROOT}/network/interface` })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${ROOT}/vsys/entry[@name='${VSYS_NAME}']/import/network/interface` })).catch(missingAsEmpty),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${ROOT}/vsys/entry[@name='${VSYS_NAME}']/server-profile/dns` })).catch(missingAsEmpty)
        ])
        if (cancelled) return
        const shared = entriesFromNode(parseConfigResponse(sharedResult.raw, SHARED_STEPS)).map((entry): Row => {
          const name = entry.attributes.name ?? ''
          return { key: `shared:${name}`, name, location: 'shared', entry, data: readEditor(entry, 'shared') }
        })
        const vsys = entriesFromNode(parseConfigResponse(vsysResult.raw, VSYS_STEPS)).map((entry): Row => {
          const name = entry.attributes.name ?? ''
          return { key: `vsys:${name}`, name, location: 'vsys', entry, data: readEditor(entry, 'vsys') }
        })
        setRows([...shared, ...vsys])
        setInterfaceNames(collectInterfaceNames(parseConfigResponse(ifResult.raw, INTERFACE_STEPS)))
        const importNode = parseConfigResponse(importResult.raw, IMPORT_STEPS)
        setVsysInterfaces((importNode?.children ?? [])
          .filter((child) => child.tag === 'member')
          .map((child) => child.text?.trim() ?? '')
          .filter(Boolean)
          .sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
        setServerProfiles(entriesFromNode(parseConfigResponse(profileResult.raw, PROFILE_STEPS)).map((entry) => entry.attributes.name ?? '').filter(Boolean))
        setSelectedKeys([])
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setRows([])
        else {
          setError(messageOf(loadError))
          setRows([])
        }
        setInterfaceNames([])
        setVsysInterfaces([])
        setServerProfiles([])
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const locationLabel = (location: DnsProxyLocation): string =>
    location === 'shared' ? (isEnglish ? 'Shared' : '共享') : VSYS_NAME

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...rows].sort((left, right) => {
      if (left.location !== right.location) return left.location === 'shared' ? -1 : 1
      return left.name.localeCompare(right.name, undefined, { numeric: true })
    })
    if (!needle) return sorted
    return sorted.filter((row) => {
      const data = row.data
      return [
        row.name,
        locationLabel(row.location),
        data.defaultPrimary,
        data.serverProfile,
        ...data.interfaces,
        ...data.domainServers.flatMap((rule) => [rule.name, ...rule.domainNames, rule.primary, rule.serverProfile]),
        ...data.staticEntries.flatMap((item) => [item.name, item.domain, ...item.addresses])
      ].join(' ').toLowerCase().includes(needle)
    })
  }, [rows, query, isEnglish])

  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.key)), [rows, selectedKeys])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultEditor('shared'), entry: null })
    setDialogTab('rules')
    setInterfaceDraft('')
    setFormError('')
  }

  const openEdit = (row: Row): void => {
    setEditor({
      isNew: false,
      originalName: row.name,
      ...readEditor(row.entry, row.location),
      location: row.location,
      entry: cloneElement(row.entry)
    })
    setDialogTab('rules')
    setInterfaceDraft('')
    setFormError('')
  }

  const updateEditor = (patch: Partial<DnsProxyEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }

  const availableInterfaces = useMemo(() => {
    if (!editor) return { list: [] as string[], empty: false }
    const base = editor.location === 'shared' ? interfaceNames : vsysInterfaces
    const values = new Set(base)
    for (const item of editor.interfaces) values.add(item)
    return {
      list: [...values].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })),
      empty: editor.location === 'vsys' && vsysInterfaces.length === 0
    }
  }, [editor, interfaceNames, vsysInterfaces])

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const location = editor.location
    const validationError = validateDnsProxy(editor, isEnglish, {
      interfaceNames,
      vsysInterfaces,
      serverProfiles,
      existingNames: rows.filter((row) => row.location === location).map((row) => row.name)
    })
    if (validationError) {
      setFormError(validationError)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const name = editor.name.trim()
      const entry = applyEditor(editor)
      const base = dnsProxyBaseXPath(location)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: base, element: serializeElement(entry) }
            : { action: 'edit', xpath: `${base}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `DNS Proxy “${name}” created (not yet committed).` : `已创建 DNS 代理“${name}”（尚未提交）。`
          : isEnglish ? `DNS Proxy “${name}” saved (not yet committed).` : `已保存 DNS 代理“${name}”（尚未提交）。`,
        'success'
      )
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
    if (offline || selectedRows.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete DNS Proxy?' : '删除 DNS 代理？',
      message: isEnglish
        ? `Delete ${selectedRows.length} selected DNS Proxy entr${selectedRows.length === 1 ? 'y' : 'ies'}? The change is not committed until you commit the candidate configuration.`
        : `确定删除选中的 ${selectedRows.length} 条 DNS 代理吗？删除后需提交候选配置才会生效。`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) {
        await unwrap(
          window.pa.executeRawApi({
            action: 'delete',
            xpath: `${dnsProxyBaseXPath(row.location)}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`
          })
        )
      }
      notify(isEnglish ? `${selectedRows.length} DNS Proxy entr${selectedRows.length === 1 ? 'y' : 'ies'} deleted (not yet committed).` : `已删除 ${selectedRows.length} 条 DNS 代理（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const columns = useMemo(
    () => [
      {
        key: 'name',
        label: isEnglish ? 'NAME' : '名称',
        width: 170,
        render: (row: Row) => (
          <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button>
        )
      },
      { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 100, render: (row: Row) => locationLabel(row.location) },
      {
        key: 'enabled',
        label: isEnglish ? 'ENABLED' : '启用',
        width: 70,
        render: (row: Row) => row.data.enabled ? 'yes' : 'no'
      },
      {
        key: 'interfaces',
        label: isEnglish ? 'INTERFACES' : '接口',
        width: 160,
        render: (row: Row) => row.data.interfaces.length > 0 ? row.data.interfaces.join(', ') : '—'
      },
      { key: 'primary', label: isEnglish ? 'PRIMARY DNS' : '主 DNS', width: 120, render: (row: Row) => row.data.defaultPrimary || '—' },
      { key: 'secondary', label: isEnglish ? 'SECONDARY DNS' : '备用 DNS', width: 120, render: (row: Row) => row.data.defaultSecondary || '—' },
      { key: 'profile', label: isEnglish ? 'DNS SERVER PROFILE' : 'DNS 服务器配置文件', width: 150, render: (row: Row) => row.data.serverProfile || '—' },
      { key: 'cache', label: isEnglish ? 'CACHE ENABLED' : '缓存启用', width: 100, render: (row: Row) => row.data.cacheEnabled ? 'yes' : 'no' },
      { key: 'static', label: isEnglish ? 'STATIC DNS COUNT' : '静态 DNS 数量', width: 110, render: (row: Row) => row.data.staticEntries.length }
    ],
    [isEnglish]
  )

  const actions = [
    {
      key: 'add',
      label: isEnglish ? 'Add DNS Proxy' : '新建 DNS 代理',
      icon: <CirclePlus size={14} />,
      onClick: openCreate,
      disabled: offline || loading
    },
    {
      key: 'delete',
      label: isEnglish ? 'Delete' : '删除',
      icon: <CircleMinus size={14} />,
      onClick: () => void deleteSelected(),
      disabled: offline || selectedRows.length === 0
    },
    {
      key: 'refresh',
      label: isEnglish ? 'Refresh' : '刷新',
      icon: <RefreshCw size={14} />,
      onClick: reload,
      disabled: loading
    }
  ]

  const addRule = (): void => {
    if (!editor) return
    updateEditor({ domainServers: [...editor.domainServers, { key: nextKey('rule'), name: '', cacheable: true, domainNames: [], primary: '', secondary: '', serverProfile: '' }] })
  }
  const updateRule = (key: string, patch: Partial<DnsProxyRuleDraft>): void => {
    if (!editor) return
    updateEditor({ domainServers: editor.domainServers.map((row) => row.key === key ? { ...row, ...patch } : row) })
  }
  const removeRule = (key: string): void => {
    if (!editor) return
    updateEditor({ domainServers: editor.domainServers.filter((row) => row.key !== key) })
  }
  const addStatic = (): void => {
    if (!editor) return
    updateEditor({ staticEntries: [...editor.staticEntries, { key: nextKey('static'), name: '', domain: '', addresses: [] }] })
  }
  const updateStatic = (key: string, patch: Partial<DnsProxyStaticDraft>): void => {
    if (!editor) return
    updateEditor({ staticEntries: editor.staticEntries.map((row) => row.key === key ? { ...row, ...patch } : row) })
  }
  const removeStatic = (key: string): void => {
    if (!editor) return
    updateEditor({ staticEntries: editor.staticEntries.filter((row) => row.key !== key) })
  }

  const dialog = editor ? (
    <CwDialog
      title={isEnglish ? 'DNS Proxy' : 'DNS 代理'}
      isEnglish={isEnglish}
      onCancel={closeEditor}
      onConfirm={() => void save()}
      confirmDisabled={saving}
      confirmLabel={isEnglish ? 'Save DNS Proxy' : '保存 DNS 代理'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      width={800}
      className="cwui-dnsproxy-dialog-shell"
    >
      <div className="cwui-dnsproxy-dialog">
        <div className="cwui-dnsproxy-grid cwui-dnsproxy-topgrid">
          <div className="cwui-dnsproxy-top-left">
            <CwFormRow label="">
              <label className="cwui-check">
                <input type="checkbox" checked={editor.enabled} onChange={(event) => updateEditor({ enabled: event.target.checked })} />
                <span>{isEnglish ? 'Enable' : '启用'}</span>
              </label>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input
                id="cw-dnsproxy-name"
                className="cwui-input"
                value={editor.name}
                disabled={!editor.isNew}
                maxLength={31}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </CwFormRow>
            {multiVsys ? (
              <CwFormRow label={isEnglish ? 'Location' : '位置'}>
                <select
                  id="cw-dnsproxy-location"
                  className="cwui-select"
                  value={editor.location}
                  disabled={!editor.isNew}
                  onChange={(event) => updateEditor({ location: event.target.value === 'vsys' ? 'vsys' : 'shared', interfaces: [] })}
                >
                  <option value="shared">{isEnglish ? 'Shared' : '共享'}</option>
                  <option value="vsys">{isEnglish ? `${VSYS_NAME} (Virtual System)` : `${VSYS_NAME}（虚拟系统）`}</option>
                </select>
              </CwFormRow>
            ) : null}
            {editor.location === 'shared' ? (
              <>
                <CwFormRow label={isEnglish ? 'Inheritance Source' : '继承来源'}>
                  <select id="cw-dnsproxy-inherit-source" className="cwui-select" value={editor.inheritSource} onChange={(event) => updateEditor({ inheritSource: event.target.value })}>
                    <option value="">{isEnglish ? 'None' : '无'}</option>
                    {[...new Set([...(editor.inheritSource ? [editor.inheritSource] : []), ...availableInterfaces.list])]
                      .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
                      .map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                  <button type="button" className="cwui-link cwui-dnsproxy-inherit-link" disabled={!editor.inheritSource} onClick={() => notify(isEnglish ? 'Inheritance source status is available from the original Web UI.' : '继承来源状态请在原版 Web UI 中查看。', 'info')}>
                    {isEnglish ? 'Check inheritance source status' : '检查继承来源状态'}
                  </button>
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Primary' : '主 DNS'}>
                  <input id="cw-dnsproxy-primary" className="cwui-input" value={editor.defaultPrimary} spellCheck={false} placeholder="8.8.8.8" onChange={(event) => updateEditor({ defaultPrimary: event.target.value })} />
                </CwFormRow>
                <CwFormRow label={isEnglish ? 'Secondary' : '备用 DNS'}>
                  <input id="cw-dnsproxy-secondary" className="cwui-input" value={editor.defaultSecondary} spellCheck={false} placeholder="8.8.4.4" onChange={(event) => updateEditor({ defaultSecondary: event.target.value })} />
                </CwFormRow>
              </>
            ) : (
              <CwFormRow label={isEnglish ? 'Server Profile' : '服务器配置文件'}>
                <input id="cw-dnsproxy-profile" className="cwui-input" list="cw-dnsproxy-profile-options" value={editor.serverProfile} spellCheck={false} placeholder={serverProfiles[0] ?? 'dns-profile'} onChange={(event) => updateEditor({ serverProfile: event.target.value })} />
                <datalist id="cw-dnsproxy-profile-options">
                  {serverProfiles.map((name) => <option key={name} value={name} />)}
                </datalist>
              </CwFormRow>
            )}
          </div>
          <div className="cwui-dnsproxy-top-right">
            <div className="cwui-dnsproxy-interface-title">{isEnglish ? 'INTERFACE' : '接口'}</div>
            <div className="cwui-dnsproxy-interface-body">
              <div className="cwui-dnsproxy-interface-list" role="list">
                {editor.interfaces.length === 0 ? (
                  <div className="cwui-acl-empty">{isEnglish ? 'No interfaces selected.' : '尚未选择接口。'}</div>
                ) : editor.interfaces.map((name) => (
                  <div className="cwui-dnsproxy-interface-row" role="listitem" key={name}>
                    <span>{name}</span>
                    <button type="button" className="cwui-list-remove" aria-label={isEnglish ? `Remove ${name}` : `移除 ${name}`} onClick={() => updateEditor({ interfaces: editor.interfaces.filter((item) => item !== name) })}><X size={11} /></button>
                  </div>
                ))}
              </div>
              <div className="cwui-dnsproxy-interface-add">
                <select id="cw-dnsproxy-interfaces" className="cwui-select" value={interfaceDraft} onChange={(event) => setInterfaceDraft(event.target.value)}>
                  <option value="">{isEnglish ? 'Select interface' : '选择接口'}</option>
                  {availableInterfaces.list.filter((name) => !editor.interfaces.includes(name)).map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
                <button type="button" className="cwui-btn" disabled={!interfaceDraft} onClick={() => { if (!interfaceDraft) return; updateEditor({ interfaces: [...editor.interfaces, interfaceDraft] }); setInterfaceDraft('') }}>
                  <CirclePlus size={12} />{isEnglish ? 'Add' : '添加'}
                </button>
              </div>
              {availableInterfaces.empty ? (
                <div className="cwui-acl-help">
                  {isEnglish ? 'No interface is assigned to this virtual system. Assign interfaces to the virtual system before saving a virtual-system DNS Proxy entry.' : '当前虚拟系统尚未分配接口。保存虚拟系统 DNS 代理前，请先将接口分配到该虚拟系统。'}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <div className="cwui-dialog-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={dialogTab === 'rules'} className={`cwui-dialog-tab ${dialogTab === 'rules' ? 'is-active' : ''}`} onClick={() => setDialogTab('rules')}>{isEnglish ? 'DNS Proxy Rules' : 'DNS 代理规则'}</button>
          <button type="button" role="tab" aria-selected={dialogTab === 'static'} className={`cwui-dialog-tab ${dialogTab === 'static' ? 'is-active' : ''}`} onClick={() => setDialogTab('static')}>{isEnglish ? 'Static Entries' : '静态条目'}</button>
          <button type="button" role="tab" aria-selected={dialogTab === 'advanced'} className={`cwui-dialog-tab ${dialogTab === 'advanced' ? 'is-active' : ''}`} onClick={() => setDialogTab('advanced')}>{isEnglish ? 'Advanced' : '高级'}</button>
        </div>
        {dialogTab === 'rules' ? (
        <fieldset className="cwui-fieldset">
          <legend>{isEnglish ? 'DNS Proxy Rules' : 'DNS 代理规则'}</legend>
          {editor.domainServers.length === 0 ? (
            <>
              <div className="dnsproxy-table-wrap cwui-dnsproxy-tablewrap">
                <table className="dnsproxy-edit-table dnsproxy-rule-table">
                  <thead>
                    <tr>
                      <th>{isEnglish ? 'Name' : '名称'}</th>
                      <th>{isEnglish ? 'Cacheable' : '可缓存'}</th>
                      <th>{isEnglish ? 'Domain Name' : '域名'}</th>
                      {editor.location === 'shared' ? (
                        <>
                          <th>{isEnglish ? 'Primary' : '主 DNS'}</th>
                          <th>{isEnglish ? 'Secondary' : '备用 DNS'}</th>
                        </>
                      ) : <th>{isEnglish ? 'Server Profile' : '服务器配置文件'}</th>}
                      <th />
                    </tr>
                  </thead>
                </table>
              </div>
              <div className="dnsproxy-empty">{isEnglish ? 'No DNS Proxy rules.' : '尚未添加 DNS 代理规则。'}</div>
            </>
          ) : (
            <div className="dnsproxy-table-wrap cwui-dnsproxy-tablewrap">
              <table className="dnsproxy-edit-table dnsproxy-rule-table">
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Name' : '名称'}</th>
                    <th>{isEnglish ? 'Cacheable' : '可缓存'}</th>
                    <th>{isEnglish ? 'Domain Name' : '域名'}</th>
                    {editor.location === 'shared' ? (
                      <>
                        <th>{isEnglish ? 'Primary' : '主 DNS'}</th>
                        <th>{isEnglish ? 'Secondary' : '备用 DNS'}</th>
                      </>
                    ) : <th>{isEnglish ? 'Server Profile' : '服务器配置文件'}</th>}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {editor.domainServers.map((rule) => (
                    <tr key={rule.key}>
                      <td>
                        <input className="cwui-input" value={rule.name} maxLength={31} spellCheck={false} aria-label={isEnglish ? 'Rule name' : '规则名称'} placeholder="corp" onChange={(event) => updateRule(rule.key, { name: event.target.value })} />
                      </td>
                      <td className="dnsproxy-check-cell">
                        <input type="checkbox" checked={rule.cacheable} aria-label={isEnglish ? 'Cache this rule' : '可缓存'} onChange={(event) => updateRule(rule.key, { cacheable: event.target.checked })} />
                      </td>
                      <td>
                        <CwTagInput value={rule.domainNames} onChange={(domainNames) => updateRule(rule.key, { domainNames })} isEnglish={isEnglish} placeholder={isEnglish ? 'Enter domain then Enter...' : '输入域名后回车...'} />
                      </td>
                      {editor.location === 'shared' ? (
                        <>
                          <td><input className="cwui-input" value={rule.primary} spellCheck={false} aria-label={isEnglish ? 'Rule primary DNS' : '规则主 DNS'} placeholder="10.0.0.1" onChange={(event) => updateRule(rule.key, { primary: event.target.value })} /></td>
                          <td><input className="cwui-input" value={rule.secondary} spellCheck={false} aria-label={isEnglish ? 'Rule secondary DNS' : '规则备用 DNS'} placeholder="10.0.0.2" onChange={(event) => updateRule(rule.key, { secondary: event.target.value })} /></td>
                        </>
                      ) : (
                        <td><input className="cwui-input" list="cw-dnsproxy-profile-options" value={rule.serverProfile} spellCheck={false} aria-label={isEnglish ? 'Rule server profile' : '规则服务器配置文件'} placeholder="dns-profile" onChange={(event) => updateRule(rule.key, { serverProfile: event.target.value })} /></td>
                      )}
                      <td className="dnsproxy-remove-cell">
                        <button type="button" className="cwui-btn" aria-label={isEnglish ? 'Remove rule' : '删除规则'} onClick={() => removeRule(rule.key)}><X size={14} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="cwui-dnsproxy-inlineactions">
            <button type="button" className="cwui-btn" onClick={addRule}>{isEnglish ? 'Add Rule' : '添加规则'}</button>
          </div>
        </fieldset>

        ) : null}
        {dialogTab === 'static' ? (
        <fieldset className="cwui-fieldset">
          <legend>{isEnglish ? 'Static Entries' : '静态条目'}</legend>
          {editor.staticEntries.length === 0 ? (
            <>
              <div className="dnsproxy-table-wrap cwui-dnsproxy-tablewrap">
                <table className="dnsproxy-edit-table dnsproxy-static-table">
                  <thead>
                    <tr>
                      <th>{isEnglish ? 'Entry Name' : '条目名称'}</th>
                      <th>{isEnglish ? 'Domain' : '域名'}</th>
                      <th>{isEnglish ? 'IP Addresses' : 'IP 地址'}</th>
                      <th />
                    </tr>
                  </thead>
                </table>
              </div>
              <div className="dnsproxy-empty">{isEnglish ? 'No static DNS entries.' : '尚未添加静态 DNS 条目。'}</div>
            </>
          ) : (
            <div className="dnsproxy-table-wrap cwui-dnsproxy-tablewrap">
              <table className="dnsproxy-edit-table dnsproxy-static-table">
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Entry Name' : '条目名称'}</th>
                    <th>{isEnglish ? 'Domain' : '域名'}</th>
                    <th>{isEnglish ? 'IP Addresses' : 'IP 地址'}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {editor.staticEntries.map((row) => (
                    <tr key={row.key}>
                      <td><input className="cwui-input" value={row.name} maxLength={31} spellCheck={false} aria-label={isEnglish ? 'Static entry name' : '静态条目名称'} placeholder="host1" onChange={(event) => updateStatic(row.key, { name: event.target.value })} /></td>
                      <td><input className="cwui-input" value={row.domain} spellCheck={false} aria-label={isEnglish ? 'Static entry domain' : '静态条目域名'} placeholder="host1.example.com" onChange={(event) => updateStatic(row.key, { domain: event.target.value })} /></td>
                      <td><CwTagInput value={row.addresses} onChange={(addresses) => updateStatic(row.key, { addresses })} isEnglish={isEnglish} placeholder={isEnglish ? 'Enter IP then Enter...' : '输入 IP 后回车...'} /></td>
                      <td className="dnsproxy-remove-cell">
                        <button type="button" className="cwui-btn" aria-label={isEnglish ? 'Remove static entry' : '删除静态条目'} onClick={() => removeStatic(row.key)}><X size={14} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="cwui-dnsproxy-inlineactions">
            <button type="button" className="cwui-btn" onClick={addStatic}>{isEnglish ? 'Add Static Entry' : '添加静态条目'}</button>
          </div>
        </fieldset>

        ) : null}
        {dialogTab === 'advanced' ? (
        <fieldset className="cwui-fieldset">
          <legend>{isEnglish ? 'Cache and Query Settings' : '缓存与查询设置'}</legend>
          <div className="cwui-dnsproxy-checkrow">
            <label className="cwui-check"><input type="checkbox" checked={editor.cacheEnabled} onChange={(event) => updateEditor({ cacheEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable Cache' : '启用缓存'}</span></label>
            <label className="cwui-check"><input type="checkbox" checked={editor.cacheEdns} onChange={(event) => updateEditor({ cacheEdns: event.target.checked })} /><span>{isEnglish ? 'Cache EDNS Responses' : '缓存 EDNS 响应'}</span></label>
            <label className="cwui-check"><input type="checkbox" checked={editor.maxTtlEnabled} onChange={(event) => updateEditor({ maxTtlEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable Max TTL' : '启用最大 TTL'}</span></label>
          </div>
          <div className="cwui-dnsproxy-grid">
            <CwFormRow label={isEnglish ? 'Max TTL (seconds)' : '最大 TTL（秒）'}>
              <input className="cwui-input" value={editor.maxTtl} disabled={!editor.maxTtlEnabled} spellCheck={false} placeholder="3600" onChange={(event) => updateEditor({ maxTtl: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Max Pending TCP Requests' : '最大待处理 TCP 请求数'}>
              <input className="cwui-input" value={editor.tcpMaxPending} spellCheck={false} placeholder="64" onChange={(event) => updateEditor({ tcpMaxPending: event.target.value })} />
            </CwFormRow>
          </div>
          <div className="cwui-dnsproxy-checkrow">
            <label className="cwui-check"><input type="checkbox" checked={editor.tcpEnabled} onChange={(event) => updateEditor({ tcpEnabled: event.target.checked })} /><span>{isEnglish ? 'Enable TCP Queries' : '启用 TCP 查询'}</span></label>
          </div>
          <div className="cwui-dnsproxy-grid">
            <CwFormRow label={isEnglish ? 'UDP Retry Interval (seconds)' : 'UDP 重试间隔（秒）'}>
              <input className="cwui-input" value={editor.udpInterval} spellCheck={false} placeholder="2" onChange={(event) => updateEditor({ udpInterval: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'UDP Max Retry Attempts' : 'UDP 最大重试次数'}>
              <input className="cwui-input" value={editor.udpAttempts} spellCheck={false} placeholder="5" onChange={(event) => updateEditor({ udpAttempts: event.target.value })} />
            </CwFormRow>
          </div>
        </fieldset>

        ) : null}
        {formError ? <div className="cwui-form-error">{formError}</div> : null}
      </div>
    </CwDialog>
  ) : null

  return (
    <div className="cwui-page cwui-dnsproxy-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：DNS 代理编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load DNS Proxy entries: ' : 'DNS 代理读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={filteredRows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid
        groups={[{ columns }]}
        rows={filteredRows}
        rowKey={(row) => row.key}
        selectedKeys={selectedKeys}
        onSelectKeys={setSelectedKeys}
        loading={loading}
        isEnglish={isEnglish}
      />
      <CwActionBar actions={actions} />
      {dialog}
    </div>
  )
}
