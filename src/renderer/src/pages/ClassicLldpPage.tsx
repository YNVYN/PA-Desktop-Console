import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileDown, Settings } from 'lucide-react'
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
const LLDP_XPATH = `/config/devices/entry[@name='${DEVICE_NAME}']/network/lldp`
const INTERFACE_XPATH = `/config/devices/entry[@name='${DEVICE_NAME}']/network/interface`

type LldpSettings = {
  enable: boolean
  transmitInterval: string
  transmitDelay: string
  holdTimeMultiple: string
  notificationInterval: string
}

type LldpStatusRow = {
  name: string
  type: string
  enable: boolean
  preNegotiation: boolean
  mode: string
  profile: string
  totalTransmitted: string
  droppedTransmit: string
  totalReceived: string
  droppedTlv: string
  errors: string
  unrecognized: string
  agedOut: string
}

type LldpTab = 'status' | 'peers'

const DEFAULTS: LldpSettings = {
  enable: false,
  transmitInterval: '30',
  transmitDelay: '2',
  holdTimeMultiple: '4',
  notificationInterval: '5'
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

function readSettings(node: XmlElement | null): LldpSettings {
  return {
    enable: readText(node, 'enable', 'no') === 'yes',
    transmitInterval: readText(node, 'transmit-interval', DEFAULTS.transmitInterval),
    transmitDelay: readText(node, 'transmit-delay', DEFAULTS.transmitDelay),
    holdTimeMultiple: readText(node, 'hold-time-multiple', DEFAULTS.holdTimeMultiple),
    notificationInterval: readText(node, 'notification-interval', DEFAULTS.notificationInterval)
  }
}

function readInterfaceMode(entry: XmlElement): string {
  for (const mode of ['layer3', 'layer2', 'virtual-wire', 'tap', 'ha', 'decrypt-mirror', 'aggregate']) {
    if (entry.children.some((child) => child.tag === mode)) return mode
  }
  return ''
}

function readStatusRows(interfaceNode: XmlElement | null): LldpStatusRow[] {
  if (!interfaceNode) return []
  const rows: LldpStatusRow[] = []
  for (const kind of ['ethernet', 'aggregate-ethernet']) {
    const entries = childOf(interfaceNode, kind)?.children ?? []
    for (const entry of entries) {
      if (entry.tag !== 'entry' || !entry.attributes.name) continue
      const mode = readInterfaceMode(entry)
      if (mode !== 'layer3' && mode !== 'layer2') continue
      const lldp = childOf(childOf(entry, mode), 'lldp')
      rows.push({
        name: entry.attributes.name,
        type: mode === 'layer3' ? 'Layer3' : 'Layer2',
        enable: readText(lldp, 'enable', 'no') === 'yes',
        preNegotiation: readText(lldp, 'ha-pre-negotiation', 'no') === 'yes',
        mode: readText(lldp, 'mode', 'tx-rx'),
        profile: readText(lldp, 'profile'),
        totalTransmitted: '0',
        droppedTransmit: '0',
        totalReceived: '0',
        droppedTlv: '0',
        errors: '0',
        unrecognized: '0',
        agedOut: '0'
      })
    }
  }
  return rows.sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
}

function validateSettings(settings: LldpSettings, isEnglish: boolean): string {
  const checks: Array<[string, string, number, number, string, string]> = [
    [settings.transmitInterval, '1', 1, 3600, 'Transmit Interval', '发送间隔'],
    [settings.transmitDelay, '2', 1, 600, 'Transmit Delay', '发送延迟'],
    [settings.holdTimeMultiple, '4', 1, 100, 'Hold Time Multiple', '保持时间倍数'],
    [settings.notificationInterval, '5', 1, 3600, 'Notification Interval', '通知间隔']
  ]
  for (const [value, , min, max, en, zh] of checks) {
    const number = Number(value)
    if (!Number.isInteger(number) || number < min || number > max) {
      return isEnglish ? `${en} must be an integer between ${min} and ${max}.` : `${zh}必须是 ${min} 到 ${max} 之间的整数。`
    }
  }
  return ''
}

export function ClassicLldpPage(): JSX.Element {
  const { offline, language, notify } = useApp()
  const isEnglish = language === 'en'
  const lldpSteps = useMemo<PathStep[]>(() => [
    { key: 'devices' },
    { key: 'entry', name: DEVICE_NAME },
    { key: 'network' },
    { key: 'lldp' }
  ], [])
  const interfaceSteps = useMemo<PathStep[]>(() => [
    { key: 'devices' },
    { key: 'entry', name: DEVICE_NAME },
    { key: 'network' },
    { key: 'interface' }
  ], [])

  const [node, setNode] = useState<XmlElement | null>(null)
  const [settings, setSettings] = useState<LldpSettings>(DEFAULTS)
  const [statusRows, setStatusRows] = useState<LldpStatusRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [tab, setTab] = useState<LldpTab>('status')
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [edit, setEdit] = useState<LldpSettings | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  const fetchNode = useCallback(async (xpath: string, steps: PathStep[]): Promise<XmlElement | null> => {
    try {
      const response = await window.pa.executeRawApi({ action: 'get', xpath })
      if (!response.ok) return null
      return parseConfigResponse(response.data.raw, steps)
    } catch {
      return null
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const [configuration, interfaceNode] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: LLDP_XPATH })).catch((loadError) => {
            if (isMissingNodeError(loadError)) return null
            throw loadError
          }),
          fetchNode(INTERFACE_XPATH, interfaceSteps)
        ])
        if (cancelled) return
        const lldpNode = configuration ? parseConfigResponse(configuration.raw, lldpSteps) : null
        setNode(lldpNode)
        setSettings(readSettings(lldpNode))
        setStatusRows(readStatusRows(interfaceNode))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) {
          setNode(null)
          setSettings(DEFAULTS)
          setStatusRows([])
        } else {
          setError(messageOf(loadError))
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [fetchNode, interfaceSteps, lldpSteps, reloadKey])

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return statusRows.filter((row) => !needle || [row.name, row.type, row.mode, row.profile].join(' ').toLowerCase().includes(needle))
  }, [query, statusRows])

  const openEdit = (): void => {
    setEdit({ ...settings })
    setFormError('')
  }

  const closeEdit = (): void => {
    if (saving) return
    setEdit(null)
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!edit || saving || offline) return
    const validation = validateSettings(edit, isEnglish)
    if (validation) {
      setFormError(validation)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const updated = node ? cloneElement(node) : emptyElement('lldp')
      setLeaf(updated, 'enable', edit.enable ? 'yes' : '')
      setLeaf(updated, 'transmit-interval', edit.transmitInterval.trim())
      setLeaf(updated, 'transmit-delay', edit.transmitDelay.trim())
      setLeaf(updated, 'hold-time-multiple', edit.holdTimeMultiple.trim())
      setLeaf(updated, 'notification-interval', edit.notificationInterval.trim())
      await unwrap(window.pa.executeRawApi({ action: 'edit', xpath: LLDP_XPATH, element: serializeElement(updated) }))
      setNode(updated)
      setSettings({ ...edit })
      setEdit(null)
      notify(isEnglish ? 'LLDP settings saved (not yet committed).' : 'LLDP 设置已保存（尚未提交）。', 'success')
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const exportCsv = (): void => {
    const header = ['Interface', 'Type', 'LLDP', 'HA Pre-Negotiation', 'Mode', 'Profile', 'Total Transmitted', 'Dropped Transmit', 'Total Received', 'Dropped TLV', 'Errors', 'Unrecognized', 'Aged Out']
    const lines = filteredRows.map((row) => [row.name, row.type, row.enable ? 'Yes' : 'No', row.preNegotiation ? 'Yes' : 'No', row.mode, row.profile, row.totalTransmitted, row.droppedTransmit, row.totalReceived, row.droppedTlv, row.errors, row.unrecognized, row.agedOut].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'lldp-status.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const statusColumns = [
    { key: 'name', label: isEnglish ? 'INTERFACE' : '接口', width: 120 },
    { key: 'type', label: isEnglish ? 'TYPE' : '类型', width: 80 },
    { key: 'enable', label: 'LLDP', width: 60, render: (row: LldpStatusRow) => <input type="checkbox" checked={row.enable} readOnly disabled aria-label={`LLDP ${row.name}`} /> },
    { key: 'preneg', label: isEnglish ? 'HA PRE-NEGOTIATION' : 'HA 预协商', width: 120, render: (row: LldpStatusRow) => <input type="checkbox" checked={row.preNegotiation} readOnly disabled aria-label={`HA pre-negotiation ${row.name}`} /> },
    { key: 'mode', label: isEnglish ? 'MODE' : '模式', width: 70 },
    { key: 'profile', label: isEnglish ? 'PROFILE' : '配置', width: 110 },
    { key: 'totalTx', label: isEnglish ? 'TOTAL TRANSMITTED' : '总发送', width: 110, render: (row: LldpStatusRow) => row.totalTransmitted },
    { key: 'droppedTx', label: isEnglish ? 'DROPPED TRANSMIT' : '发送丢弃', width: 110, render: (row: LldpStatusRow) => row.droppedTransmit },
    { key: 'totalRx', label: isEnglish ? 'TOTAL RECEIVED' : '总接收', width: 100, render: (row: LldpStatusRow) => row.totalReceived },
    { key: 'droppedTlv', label: isEnglish ? 'DROPPED TLV' : '丢弃 TLV', width: 90, render: (row: LldpStatusRow) => row.droppedTlv },
    { key: 'errors', label: isEnglish ? 'ERRORS' : '错误', width: 70, render: (row: LldpStatusRow) => row.errors },
    { key: 'unrecognized', label: isEnglish ? 'UNRECOGNIZED' : '无法识别', width: 100, render: (row: LldpStatusRow) => row.unrecognized },
    { key: 'agedOut', label: isEnglish ? 'AGED OUT' : '老化', width: 80, render: (row: LldpStatusRow) => row.agedOut }
  ]

  const actions = [
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv },
    { key: 'clear', label: isEnglish ? 'Clear LLDP Statistics' : '清除 LLDP 统计', onClick: () => notify(isEnglish ? 'Clear LLDP Statistics is available from the device WebUI.' : 'LLDP 统计请通过原版 Web UI 清除。', 'info') }
  ]

  const labels = {
    enable: isEnglish ? 'Enable' : '启用',
    transmitInterval: isEnglish ? 'Transmit Interval (sec)' : '发送间隔（秒）',
    transmitDelay: isEnglish ? 'Transmit Delay (sec)' : '发送延迟（秒）',
    holdTimeMultiple: isEnglish ? 'Hold Time Multiple' : '保持时间倍数',
    notificationInterval: isEnglish ? 'Notification Interval' : '通知间隔'
  }

  return (
    <div className="cwui-page cwui-lldp-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：LLDP 编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load LLDP: ' : 'LLDP 读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <section className="cwui-lldp-card">
        <div className="cwui-lldp-card-head">
          <span>{isEnglish ? 'LLDP General' : 'LLDP 常规'}</span>
          <button type="button" className="cwui-lldp-gear" title={isEnglish ? 'Edit LLDP General' : '编辑 LLDP 常规'} aria-label={isEnglish ? 'Edit LLDP General' : '编辑 LLDP 常规'} onClick={openEdit}><Settings size={15} /></button>
        </div>
        <div className="cwui-lldp-summary">
          <div className="cwui-lldp-summary-row"><span>{labels.enable}</span><input type="checkbox" checked={settings.enable} readOnly disabled aria-label={labels.enable} /></div>
          <div className="cwui-lldp-summary-row"><span>{labels.transmitInterval}</span><span>{settings.transmitInterval}</span></div>
          <div className="cwui-lldp-summary-row"><span>{labels.transmitDelay}</span><span>{settings.transmitDelay}</span></div>
          <div className="cwui-lldp-summary-row"><span>{labels.holdTimeMultiple}</span><span>{settings.holdTimeMultiple}</span></div>
          <div className="cwui-lldp-summary-row"><span>{labels.notificationInterval}</span><span>{settings.notificationInterval}</span></div>
        </div>
      </section>
      <div className="cwui-lldp-tabs" role="tablist" aria-label={isEnglish ? 'LLDP runtime tabs' : 'LLDP 运行状态页签'}>
        <button type="button" role="tab" aria-selected={tab === 'status'} className={`cwui-lldp-tab ${tab === 'status' ? 'is-active' : ''}`} onClick={() => setTab('status')}>{isEnglish ? 'Status' : '状态'}</button>
        <button type="button" role="tab" aria-selected={tab === 'peers'} className={`cwui-lldp-tab ${tab === 'peers' ? 'is-active' : ''}`} onClick={() => setTab('peers')}>{isEnglish ? 'Peers' : '邻居'}</button>
      </div>
      {tab === 'status' ? (
        <>
          <div className="cwui-topline">
            <CwSearchBar value={query} onChange={setQuery} count={filteredRows.length} isEnglish={isEnglish} />
          </div>
          <CwGrid
            groups={[{ columns: statusColumns }]}
            rows={filteredRows}
            rowKey={(row) => row.name}
            selectedKeys={selectedKeys}
            onSelectKeys={setSelectedKeys}
            loading={loading}
            isEnglish={isEnglish}
          />
          <CwActionBar actions={actions} />
        </>
      ) : (
        <div className="cwui-lldp-peers-empty">{isEnglish ? 'No LLDP peers are available from the configuration view. Use the original WebUI for live neighbor details.' : '当前配置视图不加载 LLDP 邻居实时数据；实时邻居详情请使用原版 Web UI。'}</div>
      )}
      {edit ? (
        <CwDialog
          title={isEnglish ? 'LLDP' : 'LLDP'}
          isEnglish={isEnglish}
          onCancel={closeEdit}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
          width={500}
        >
          <div className="cwui-form cwui-lldp-dialog">
            <CwFormRow label={labels.enable}>
              <label className="cwui-check"><input id="cw-lldp-enable" type="checkbox" checked={edit.enable} onChange={(event) => setEdit({ ...edit, enable: event.target.checked })} /><span>{labels.enable}</span></label>
            </CwFormRow>
            <CwFormRow label={labels.transmitInterval}>
              <input id="cw-lldp-transmit-interval" className="cwui-input" value={edit.transmitInterval} inputMode="numeric" maxLength={4} spellCheck={false} onChange={(event) => setEdit({ ...edit, transmitInterval: event.target.value.replace(/[^\d]/g, '') })} />
            </CwFormRow>
            <CwFormRow label={labels.transmitDelay}>
              <input id="cw-lldp-transmit-delay" className="cwui-input" value={edit.transmitDelay} inputMode="numeric" maxLength={3} spellCheck={false} onChange={(event) => setEdit({ ...edit, transmitDelay: event.target.value.replace(/[^\d]/g, '') })} />
            </CwFormRow>
            <CwFormRow label={labels.holdTimeMultiple}>
              <input id="cw-lldp-hold-time" className="cwui-input" value={edit.holdTimeMultiple} inputMode="numeric" maxLength={3} spellCheck={false} onChange={(event) => setEdit({ ...edit, holdTimeMultiple: event.target.value.replace(/[^\d]/g, '') })} />
            </CwFormRow>
            <CwFormRow label={labels.notificationInterval}>
              <input id="cw-lldp-notification-interval" className="cwui-input" value={edit.notificationInterval} inputMode="numeric" maxLength={4} spellCheck={false} onChange={(event) => setEdit({ ...edit, notificationInterval: event.target.value.replace(/[^\d]/g, '') })} />
            </CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
