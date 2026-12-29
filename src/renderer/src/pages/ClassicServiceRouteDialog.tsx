import type { JSX } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../lib/app-context'
import { messageOf } from '../lib/api'
import {
  SERVICE_ROUTE_SERVICES,
  emptyServiceRouteState,
  fetchServiceRouteInterfaces,
  fetchServiceRouteRoot,
  saveServiceRouteState,
  serviceInterfaceDisplay,
  serviceRouteDefaultDisplay,
  serviceRouteLabel,
  serviceRouteStateFromRoot,
  type ServiceRouteDestinationRow,
  type ServiceRouteInterfaceInfo,
  type ServiceRouteState
} from '../lib/serviceRoute'
import { CwDialog, CwFormRow } from './classic/CwKit'
import './ClassicServiceRoute.css'

type RouteTab = 'ipv4' | 'ipv6' | 'destination'

interface ServiceEditorState {
  kind: 'services'
  tab: 'ipv4' | 'ipv6'
  names: string[]
  interfaceValue: string
  addressValue: string
}

interface DestinationEditorState {
  kind: 'destination'
  mode: 'new' | 'edit'
  names: string[]
  name: string
  interfaceValue: string
  addressValue: string
}

type EditorState = ServiceEditorState | DestinationEditorState

function validFamilyAddress(family: 'ipv4' | 'ipv6', value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return true
  if (family === 'ipv4') {
    const [address, mask] = trimmed.split('/')
    const octets = address.split('.')
    if (octets.length !== 4 || (mask !== undefined && !/^\d{1,2}$/.test(mask))) return false
    if (mask !== undefined && Number(mask) > 32) return false
    return octets.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
  }
  return trimmed.includes(':') && /^[0-9a-fA-F:.]+(?:\/\d{1,3})?$/.test(trimmed)
}

function defaultAddress(family: 'ipv4' | 'ipv6', info: ServiceRouteInterfaceInfo | undefined): string {
  if (!info) return ''
  return family === 'ipv4' ? info.ipv4[0] ?? '' : info.ipv6[0] ?? ''
}

export function ClassicServiceRouteDialog({ onClose }: { onClose: () => void }): JSX.Element {
  const { language, snapshot, session, offline, notify } = useApp()
  const isEnglish = language === 'en'
  const [initial, setInitial] = useState<ServiceRouteState>(() => emptyServiceRouteState())
  const [state, setState] = useState<ServiceRouteState>(() => emptyServiceRouteState())
  const [interfaceInfos, setInterfaceInfos] = useState<ServiceRouteInterfaceInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [activeTab, setActiveTab] = useState<RouteTab>('ipv4')
  const [selectedIpv4, setSelectedIpv4] = useState<string[]>([])
  const [selectedIpv6, setSelectedIpv6] = useState<string[]>([])
  const [selectedDestinations, setSelectedDestinations] = useState<string[]>([])
  const [editor, setEditor] = useState<EditorState | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadError('')
    void Promise.all([
      fetchServiceRouteRoot(),
      fetchServiceRouteInterfaces().catch(() => [] as ServiceRouteInterfaceInfo[])
    ])
      .then(([root, fetchedInterfaces]) => {
        if (cancelled) return
        const next = serviceRouteStateFromRoot(root)
        setInitial(next)
        setState(next)
        setInterfaceInfos(fetchedInterfaces)
      })
      .catch((readError: unknown) => {
        if (!cancelled) setLoadError(messageOf(readError))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const interfaceNames = useMemo(() => {
    const names = new Set<string>(['management', ...snapshot.interfaces, ...interfaceInfos.map((item) => item.name)])
    return [...names].sort((left, right) => {
      if (left === 'management') return -1
      if (right === 'management') return 1
      return left.localeCompare(right, undefined, { numeric: true })
    })
  }, [interfaceInfos, snapshot.interfaces])

  const interfaceMap = useMemo(
    () => new Map(interfaceInfos.map((item) => [item.name, item])),
    [interfaceInfos]
  )

  const dirty = useMemo(() => JSON.stringify(initial) !== JSON.stringify(state), [initial, state])

  const addressesFor = (interfaceValue: string, family: 'ipv4' | 'ipv6'): string[] => {
    if (interfaceValue && interfaceMap.has(interfaceValue)) {
      return family === 'ipv4' ? interfaceMap.get(interfaceValue)?.ipv4 ?? [] : interfaceMap.get(interfaceValue)?.ipv6 ?? []
    }
    const all = new Set<string>()
    for (const info of interfaceInfos) {
      for (const address of family === 'ipv4' ? info.ipv4 : info.ipv6) all.add(address)
    }
    return [...all].sort()
  }

  const openServiceEditor = (): void => {
    const names = activeTab === 'ipv4' ? selectedIpv4 : activeTab === 'ipv6' ? selectedIpv6 : []
    if (names.length === 0) {
      setError(isEnglish ? 'Select the services first.' : '请先选择服务。')
      return
    }
    const first = names.length === 1 ? state.services.find((row) => row.name === names[0]) : undefined
    setEditor({
      kind: 'services',
      tab: activeTab as 'ipv4' | 'ipv6',
      names,
      interfaceValue: first ? (activeTab === 'ipv4' ? first.ipv4Interface : first.ipv6Interface) : '',
      addressValue: first ? (activeTab === 'ipv4' ? first.ipv4Address : first.ipv6Address) : ''
    })
    setError('')
  }

  const openDestinationEditor = (mode: 'new' | 'edit'): void => {
    if (mode === 'edit') {
      if (selectedDestinations.length === 0) {
        setError(isEnglish ? 'Select the destinations first.' : '请先选择目标。')
        return
      }
      const first = selectedDestinations.length === 1
        ? state.destinations.find((row) => row.name === selectedDestinations[0])
        : undefined
      setEditor({
        kind: 'destination',
        mode,
        names: selectedDestinations,
        name: first?.name ?? '',
        interfaceValue: first?.interface ?? '',
        addressValue: first?.address ?? ''
      })
    } else {
      setEditor({
        kind: 'destination',
        mode,
        names: [],
        name: '',
        interfaceValue: '',
        addressValue: ''
      })
    }
    setError('')
  }

  const updateEditor = (patch: Partial<EditorState>): void => {
    setEditor((current) => current ? { ...current, ...patch } as EditorState : current)
    setError('')
  }

  const changeEditorInterface = (value: string): void => {
    setEditor((current) => {
      if (!current) return current
      const family: 'ipv4' | 'ipv6' = current.kind === 'services' ? current.tab : 'ipv4'
      const managementAddress = family === 'ipv4' ? (session.host ?? '').trim() : ''
      const nextInfo = interfaceMap.get(value)
      return {
        ...current,
        interfaceValue: value,
        addressValue:
          value === 'management'
            ? managementAddress
            : value
              ? defaultAddress(family, nextInfo)
              : ''
      }
    })
    setError('')
  }

  const editorAddressOptions = useMemo(() => {
    if (!editor) return []
    const family: 'ipv4' | 'ipv6' = editor.kind === 'services' ? editor.tab : 'ipv4'
    return addressesFor(editor.interfaceValue, family)
  }, [editor, interfaceInfos, interfaceMap])

  const confirmEditor = (): void => {
    if (!editor) return
    if (editor.kind === 'services') {
      const family = editor.tab
      if (!validFamilyAddress(family, editor.addressValue)) {
        setError(isEnglish
          ? `Enter a valid IPv${family === 'ipv4' ? 4 : 6} source address or leave it empty for the default.`
          : `请输入有效的 IPv${family === 'ipv4' ? 4 : 6} 源地址，或留空使用默认值。`)
        return
      }
      if (editor.interfaceValue && !editor.addressValue.trim()) {
        setError(isEnglish
          ? 'Enter a source address for the selected interface.'
          : '请为所选接口输入源地址。')
        return
      }
      const names = new Set(editor.names)
      setState((current) => ({
        ...current,
        services: current.services.map((row) => {
          if (!names.has(row.name)) return row
          if (family === 'ipv4') {
            return { ...row, ipv4Interface: editor.interfaceValue, ipv4Address: editor.addressValue.trim() }
          }
          return { ...row, ipv6Interface: editor.interfaceValue, ipv6Address: editor.addressValue.trim() }
        })
      }))
      if (family === 'ipv4') setSelectedIpv4([])
      else setSelectedIpv6([])
      setEditor(null)
      setError('')
      return
    }
    const name = editor.name.trim()
    if (editor.mode === 'new') {
      if (!name) {
        setError(isEnglish ? 'Enter a destination name.' : '请输入目标名称。')
        return
      }
      if (state.destinations.some((row) => row.name === name)) {
        setError(isEnglish ? `Destination “${name}” already exists.` : `目标“${name}”已存在。`)
        return
      }
    }
    if (!editor.addressValue.trim()) {
      setError(isEnglish ? 'Enter a source address for the destination.' : '请输入该目标的源地址。')
      return
    }
    if (!validFamilyAddress('ipv4', editor.addressValue)) {
      setError(isEnglish ? 'Enter a valid IPv4 source address.' : '请输入有效的 IPv4 源地址。')
      return
    }
    setState((current) => {
      if (editor.mode === 'new') {
        return {
          ...current,
          destinations: [...current.destinations, {
            name,
            interface: editor.interfaceValue,
            address: editor.addressValue.trim()
          }]
        }
      }
      const names = new Set(editor.names)
      return {
        ...current,
        destinations: current.destinations.map((row) => names.has(row.name)
          ? { ...row, interface: editor.interfaceValue, address: editor.addressValue.trim() }
          : row)
      }
    })
    setSelectedDestinations([])
    setEditor(null)
    setError('')
  }

  const removeDestinations = (): void => {
    if (selectedDestinations.length === 0) {
      setError(isEnglish ? 'Select the destinations first.' : '请先选择目标。')
      return
    }
    const selected = new Set(selectedDestinations)
    setState((current) => ({
      ...current,
      destinations: current.destinations.filter((row) => !selected.has(row.name))
    }))
    setSelectedDestinations([])
  }

  const toggleService = (name: string, tab: 'ipv4' | 'ipv6'): void => {
    if (tab === 'ipv4') {
      setSelectedIpv4((current) => current.includes(name) ? current.filter((item) => item !== name) : [...current, name])
    } else {
      setSelectedIpv6((current) => current.includes(name) ? current.filter((item) => item !== name) : [...current, name])
    }
  }

  const toggleDestination = (name: string): void => {
    setSelectedDestinations((current) => current.includes(name) ? current.filter((item) => item !== name) : [...current, name])
  }

  const save = async (): Promise<void> => {
    if (saving || loading || loadError || offline) return
    if (!dirty) {
      onClose()
      return
    }
    setSaving(true)
    setError('')
    try {
      await saveServiceRouteState(state)
      notify(
        isEnglish
          ? 'Service route configuration saved to the candidate configuration.'
          : '服务路由配置已写入候选配置。',
        'success'
      )
      onClose()
    } catch (saveError) {
      const message = messageOf(saveError)
      setError(isEnglish ? `Save failed: ${message}` : `保存失败：${message}`)
      notify(isEnglish ? `Save failed: ${message}` : `保存失败：${message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const tabItems: Array<{ key: RouteTab; label: string }> = [
    { key: 'ipv4', label: 'IPv4' },
    { key: 'ipv6', label: 'IPv6' },
    { key: 'destination', label: isEnglish ? 'Destination' : '目标' }
  ]

  const selectedForTab = activeTab === 'ipv4' ? selectedIpv4 : activeTab === 'ipv6' ? selectedIpv6 : selectedDestinations
  const canApplySelected = selectedForTab.length > 0 && !saving
  const tabFamily: 'ipv4' | 'ipv6' = activeTab === 'ipv6' ? 'ipv6' : 'ipv4'
  const editorFamily: 'ipv4' | 'ipv6' = editor?.kind === 'services' ? editor.tab : 'ipv4'
  const editorInterfaceLabel = editor?.kind === 'destination'
    ? (isEnglish ? 'Any' : '任何')
    : (isEnglish ? 'Use default' : '使用默认值')

  return (
    <>
      <CwDialog
        title={isEnglish ? 'Service Route Configuration' : '服务路由配置'}
        isEnglish={isEnglish}
        width={900}
        className="cwui-service-route-dialog"
        onCancel={() => {
          if (!saving) onClose()
        }}
        onConfirm={() => void save()}
        confirmDisabled={loading || saving || offline || Boolean(loadError)}
        confirmLabel={isEnglish ? 'Save' : '保存'}
        cancelLabel={isEnglish ? 'Cancel' : '取消'}
        footer={(
          <>
            <button
              type="button"
              className="cwui-btn cwui-btn-primary"
              disabled={loading || saving || offline || Boolean(loadError)}
              onClick={() => void save()}
            >
              {saving ? (isEnglish ? 'Saving…' : '正在保存…') : isEnglish ? 'Save' : '保存'}
            </button>
            <button
              type="button"
              className="cwui-btn"
              disabled={saving}
              onClick={onClose}
            >
              {isEnglish ? 'Cancel' : '取消'}
            </button>
          </>
        )}
      >
        <div className="cwui-form cwui-service-route-form">
          <div className="cwui-form-note">
            {isEnglish
              ? 'Changes are written to the candidate configuration and take effect after commit.'
              : '修改将写入候选配置，提交后生效。'}
          </div>
          {offline ? (
            <div className="cwui-banner cwui-banner-warn">
              {isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}
            </div>
          ) : null}
          {loading ? (
            <div className="cwui-form-note">{isEnglish ? 'Loading service routes…' : '正在读取服务路由…'}</div>
          ) : loadError ? (
            <div className="cwui-form-error">
              {isEnglish ? `Failed to load service routes: ${loadError}` : `读取服务路由失败：${loadError}`}
            </div>
          ) : (
            <>
              <div className="cwui-radio-row cwui-service-route-modes">
                <label className="cwui-radio">
                  <input
                    type="radio"
                    name="cwui-service-route-mode"
                    checked={state.mode === 'management'}
                    disabled={saving}
                    onChange={() => setState((current) => ({ ...current, mode: 'management' }))}
                  />
                  <span>{isEnglish ? 'Use Management Interface for all' : '对所有项使用管理接口'}</span>
                </label>
                <label className="cwui-radio">
                  <input
                    type="radio"
                    name="cwui-service-route-mode"
                    checked={state.mode === 'custom'}
                    disabled={saving}
                    onChange={() => setState((current) => ({ ...current, mode: 'custom' }))}
                  />
                  <span>{isEnglish ? 'Customize' : '自定义'}</span>
                </label>
              </div>

              {state.mode === 'management' ? (
                <div className="cwui-service-route-note">
                  {isEnglish
                    ? 'All service routes will use the management interface.'
                    : '所有服务路由将使用管理接口。'}
                </div>
              ) : (
                <>
                  <div className="cwui-dialog-tabs" role="tablist">
                    {tabItems.map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        role="tab"
                        aria-selected={activeTab === tab.key}
                        className={`cwui-dialog-tab ${activeTab === tab.key ? 'is-active' : ''}`}
                        onClick={() => {
                          setActiveTab(tab.key)
                          setError('')
                        }}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="cwui-service-route-grid-wrap">
                    <table className="cwui-grid cwui-service-route-grid">
                      <thead>
                        <tr>
                          <th className="cwui-service-route-check" />
                          <th>{activeTab === 'destination' ? (isEnglish ? 'Destination' : '目标') : (isEnglish ? 'Service' : '服务')}</th>
                          <th>{isEnglish ? 'Source Interface' : '源接口'}</th>
                          <th>{isEnglish ? 'Source Address' : '源地址'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeTab === 'destination' ? (
                          state.destinations.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="cwui-service-route-empty">
                                {isEnglish ? 'No custom destinations.' : '尚未配置自定义目标。'}
                              </td>
                            </tr>
                          ) : state.destinations.map((row) => (
                            <tr key={row.name}>
                              <td className="cwui-service-route-check">
                                <input
                                  type="checkbox"
                                  className="cwui-row-check"
                                  checked={selectedDestinations.includes(row.name)}
                                  onChange={() => toggleDestination(row.name)}
                                />
                              </td>
                              <td>{row.name}</td>
                              <td>{serviceInterfaceDisplay(row.interface, isEnglish) || serviceRouteDefaultDisplay('', isEnglish, 'destination')}</td>
                              <td>{serviceRouteDefaultDisplay(row.address, isEnglish, 'destination')}</td>
                            </tr>
                          ))
                        ) : (
                          state.services.map((row) => {
                            const service = SERVICE_ROUTE_SERVICES.find((item) => item.id === row.name)
                            const label = service ? serviceRouteLabel(service, isEnglish) : row.name
                            const isIpv6 = activeTab === 'ipv6'
                            const interfaceValue = isIpv6 ? row.ipv6Interface : row.ipv4Interface
                            const addressValue = isIpv6 ? row.ipv6Address : row.ipv4Address
                            const selected = isIpv6 ? selectedIpv6.includes(row.name) : selectedIpv4.includes(row.name)
                            return (
                              <tr key={row.name}>
                                <td className="cwui-service-route-check">
                                  <input
                                    type="checkbox"
                                    className="cwui-row-check"
                                    checked={selected}
                                    onChange={() => toggleService(row.name, isIpv6 ? 'ipv6' : 'ipv4')}
                                  />
                                </td>
                                <td>{label}</td>
                                <td>{serviceRouteDefaultDisplay(interfaceValue, isEnglish, 'service')}</td>
                                <td>{serviceRouteDefaultDisplay(addressValue, isEnglish, 'service')}</td>
                              </tr>
                            )
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className="cwui-service-route-actions">
                    {activeTab === 'destination' ? (
                      <>
                        <button type="button" className="cwui-btn" disabled={saving} onClick={() => openDestinationEditor('new')}>
                          {isEnglish ? 'Add Destination' : '添加目标'}
                        </button>
                        <button type="button" className="cwui-btn" disabled={saving || selectedDestinations.length === 0} onClick={removeDestinations}>
                          {isEnglish ? 'Delete' : '删除'}
                        </button>
                      </>
                    ) : null}
                    <button
                      type="button"
                      className="cwui-btn"
                      disabled={!canApplySelected}
                      onClick={() => activeTab === 'destination' ? openDestinationEditor('edit') : openServiceEditor()}
                    >
                      {isEnglish ? 'Set Selected Service Routes' : '设置所选服务路径'}
                    </button>
                  </div>
                </>
              )}

              {error ? <div className="cwui-form-error">{error}</div> : null}
            </>
          )}
        </div>
      </CwDialog>

      {editor ? (
        <CwDialog
          title={editor.kind === 'services'
            ? (isEnglish ? 'Service Route Source' : '服务路由源')
            : editor.mode === 'new'
              ? (isEnglish ? 'Add Destination' : '添加目标')
              : (isEnglish ? 'Edit Destination' : '编辑目标')}
          isEnglish={isEnglish}
          width={460}
          className="cwui-service-route-source-dialog"
          onCancel={() => setEditor(null)}
          onConfirm={confirmEditor}
          confirmLabel={isEnglish ? 'OK' : '确定'}
          cancelLabel={isEnglish ? 'Cancel' : '取消'}
        >
          <div className="cwui-form">
            {editor.kind === 'destination' ? (
              <CwFormRow label={isEnglish ? 'Destination' : '目标'}>
                <input
                  className="cwui-input"
                  value={editor.name}
                  disabled={editor.mode === 'edit'}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) => updateEditor({ name: event.target.value } as Partial<EditorState>)}
                />
              </CwFormRow>
            ) : null}
            <CwFormRow label={isEnglish ? 'Source Interface' : '源接口'}>
              <select
                className="cwui-select"
                value={editor.interfaceValue}
                onChange={(event) => changeEditorInterface(event.target.value)}
              >
                <option value="">{editorInterfaceLabel}</option>
                {interfaceNames.map((name) => (
                  <option key={name} value={name}>
                    {serviceInterfaceDisplay(name, isEnglish)}
                  </option>
                ))}
              </select>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Source Address' : '源地址'}>
              <input
                className="cwui-input"
                value={editor.addressValue}
                list="cwui-service-route-address-options"
                spellCheck={false}
                autoComplete="off"
                placeholder={editorInterfaceLabel}
                onChange={(event) => updateEditor({ addressValue: event.target.value } as Partial<EditorState>)}
              />
              <datalist id="cwui-service-route-address-options">
                {editorAddressOptions.map((address) => (
                  <option key={address} value={address} />
                ))}
              </datalist>
            </CwFormRow>
            <div className="cwui-form-note">
              {isEnglish
                ? 'Choose an interface to fill its address automatically. A source address is required when an interface is selected.'
                : '选择接口后会自动填入该接口的地址。选择接口时必须填写源地址。'}
            </div>
            {error ? <div className="cwui-form-error">{error}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </>
  )
}
