import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileDown, RadioTower, RefreshCw, Search, Settings } from 'lucide-react'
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
  Drawer,
  EmptyState,
  Field,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './LldpPage.css'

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
  const trimmed = value.trim()
  if (trimmed) {
    const node = emptyElement(tag)
    node.text = trimmed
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
  const checks: Array<[string, number, number, string, string]> = [
    [settings.transmitInterval, 1, 3600, 'Transmit Interval', '发送间隔'],
    [settings.transmitDelay, 1, 600, 'Transmit Delay', '发送延迟'],
    [settings.holdTimeMultiple, 1, 100, 'Hold Time Multiple', '保持时间倍数'],
    [settings.notificationInterval, 1, 3600, 'Notification Interval', '通知间隔']
  ]
  for (const [value, min, max, en, zh] of checks) {
    const number = Number(value)
    if (!Number.isInteger(number) || number < min || number > max) {
      return isEnglish
        ? `${en} must be an integer between ${min} and ${max}.`
        : `${zh}必须是 ${min} 到 ${max} 之间的整数。`
    }
  }
  return ''
}

export function LldpPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const lldpSteps = useMemo<PathStep[]>(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'lldp' }
    ],
    []
  )
  const interfaceSteps = useMemo<PathStep[]>(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'interface' }
    ],
    []
  )

  const [node, setNode] = useState<XmlElement | null>(null)
  const [settings, setSettings] = useState<LldpSettings>(DEFAULTS)
  const [statusRows, setStatusRows] = useState<LldpStatusRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [tab, setTab] = useState<LldpTab>('status')
  const [query, setQuery] = useState('')
  const [edit, setEdit] = useState<LldpSettings | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  const fetchNode = useCallback(
    async (xpath: string, pathSteps: PathStep[]): Promise<XmlElement | null> => {
      try {
        const response = await window.pa.executeRawApi({ action: 'get', xpath })
        if (!response.ok) return null
        return parseConfigResponse(response.data.raw, pathSteps)
      } catch {
        return null
      }
    },
    []
  )

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const [configuration, interfaceNode] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: LLDP_XPATH })).catch(
            (loadError: unknown) => {
              if (isMissingNodeError(loadError)) return null
              throw loadError
            }
          ),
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
    return statusRows.filter(
      (row) =>
        !needle ||
        [row.name, row.type, row.mode, row.profile].join(' ').toLowerCase().includes(needle)
    )
  }, [query, statusRows])

  const { page, setPage, pageCount, pageItems, total } = usePagedList(filteredRows, query)

  const openEdit = (): void => {
    if (offline) return
    setEdit({ ...settings })
    setDirty(false)
    setFormError('')
  }

  const updateEdit = (patch: Partial<LldpSettings>): void => {
    setEdit((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to the LLDP general settings will be lost on close.'
          : 'LLDP 常规设置的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEdit(null)
    setDirty(false)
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
      await unwrap(
        window.pa.executeRawApi(
          node
            ? { action: 'edit', xpath: LLDP_XPATH, element: serializeElement(updated) }
            : { action: 'set', xpath: LLDP_XPATH, element: serializeElement(updated) }
        )
      )
      setNode(updated)
      setSettings({ ...edit })
      setEdit(null)
      setDirty(false)
      notify(
        isEnglish ? 'LLDP settings saved (not yet committed).' : 'LLDP 设置已保存（尚未提交）。',
        'success'
      )
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const exportCsv = (): void => {
    const header = [
      'Interface',
      'Type',
      'LLDP',
      'HA Pre-Negotiation',
      'Mode',
      'Profile',
      'Total Transmitted',
      'Dropped Transmit',
      'Total Received',
      'Dropped TLV',
      'Errors',
      'Unrecognized',
      'Aged Out'
    ]
    const lines = filteredRows.map((row) =>
      [
        row.name,
        row.type,
        row.enable ? 'Yes' : 'No',
        row.preNegotiation ? 'Yes' : 'No',
        row.mode,
        row.profile,
        row.totalTransmitted,
        row.droppedTransmit,
        row.totalReceived,
        row.droppedTlv,
        row.errors,
        row.unrecognized,
        row.agedOut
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
    anchor.download = 'lldp-status.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const labels = {
    enable: isEnglish ? 'Enable' : '启用',
    transmitInterval: isEnglish ? 'Transmit Interval (sec)' : '发送间隔（秒）',
    transmitDelay: isEnglish ? 'Transmit Delay (sec)' : '发送延迟（秒）',
    holdTimeMultiple: isEnglish ? 'Hold Time Multiple' : '保持时间倍数',
    notificationInterval: isEnglish ? 'Notification Interval' : '通知间隔'
  }

  const loadingState = loading && statusRows.length === 0 && !error

  return (
    <div className="page lldp-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > LLDP' : '网络 > LLDP'}
        title="LLDP"
        description={
          isEnglish
            ? 'Configure LLDP general timers and inspect per-interface LLDP configuration read from the candidate configuration.'
            : '配置 LLDP 常规定时器，并查看从候选配置读取的各接口 LLDP 配置状态。'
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
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：LLDP 编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load LLDP: ' : 'LLDP 读取失败：'}
          {error}
          <button type="button" className="text-link lldp-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel lldp-settings-panel">
        <div className="lldp-settings-head">
          <div>
            <h2>{isEnglish ? 'LLDP General' : 'LLDP 常规'}</h2>
            <p>
              {isEnglish
                ? 'Global LLDP behavior. The per-interface LLDP settings appear in the status table below.'
                : 'LLDP 全局行为；各接口的 LLDP 配置显示在下方的状态表中。'}
            </p>
          </div>
          <Button
            variant="secondary"
            icon={<Settings size={15} />}
            onClick={openEdit}
            disabled={offline || loading}
          >
            {isEnglish ? 'Edit LLDP General' : '编辑 LLDP 常规'}
          </Button>
        </div>
        <div className="lldp-settings-grid">
          <div className="lldp-setting">
            <span>{labels.enable}</span>
            <Badge tone={settings.enable ? 'green' : 'neutral'}>
              {settings.enable ? (isEnglish ? 'Yes' : '是') : isEnglish ? 'No' : '否'}
            </Badge>
          </div>
          <div className="lldp-setting">
            <span>{labels.transmitInterval}</span>
            <strong>{settings.transmitInterval}</strong>
          </div>
          <div className="lldp-setting">
            <span>{labels.transmitDelay}</span>
            <strong>{settings.transmitDelay}</strong>
          </div>
          <div className="lldp-setting">
            <span>{labels.holdTimeMultiple}</span>
            <strong>{settings.holdTimeMultiple}</strong>
          </div>
          <div className="lldp-setting">
            <span>{labels.notificationInterval}</span>
            <strong>{settings.notificationInterval}</strong>
          </div>
        </div>
      </section>

      <div className="lldp-tabs" role="tablist" aria-label={isEnglish ? 'LLDP runtime tabs' : 'LLDP 运行状态页签'}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'status'}
          className={`lldp-tab ${tab === 'status' ? 'is-active' : ''}`}
          onClick={() => setTab('status')}
        >
          {isEnglish ? 'Status' : '状态'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'peers'}
          className={`lldp-tab ${tab === 'peers' ? 'is-active' : ''}`}
          onClick={() => setTab('peers')}
        >
          {isEnglish ? 'Peers' : '邻居'}
        </button>
      </div>

      {tab === 'status' ? (
        <section className="panel lldp-status-panel">
          <div className="panel-toolbar lldp-toolbar">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder={isEnglish ? 'Search interface, type, mode or profile...' : '搜索接口、类型、模式或配置文件...'}
            />
            <div className="toolbar-meta lldp-toolbar-meta">
              {query ? (
                <Badge tone="blue">{isEnglish ? `${total} matched` : `筛选出 ${total} 条`}</Badge>
              ) : (
                <span>{isEnglish ? `${total} interface(s)` : `共 ${total} 个接口`}</span>
              )}
              <Button
                variant="ghost"
                icon={<FileDown size={15} />}
                onClick={exportCsv}
                disabled={filteredRows.length === 0}
              >
                {isEnglish ? 'Export CSV' : '导出 CSV'}
              </Button>
              <Button
                variant="ghost"
                onClick={() =>
                  notify(
                    isEnglish
                      ? 'Clear LLDP Statistics is available from the device WebUI.'
                      : 'LLDP 统计请通过原版 Web UI 清除。',
                    'info'
                  )
                }
              >
                {isEnglish ? 'Clear LLDP Statistics' : '清除 LLDP 统计'}
              </Button>
            </div>
          </div>

          {loadingState ? (
            <SkeletonRows rows={6} />
          ) : filteredRows.length === 0 ? (
            <EmptyState
              icon={query ? <Search size={26} /> : <RadioTower size={26} />}
              title={
                query
                  ? isEnglish
                    ? 'No matching interfaces'
                    : '没有匹配的接口'
                  : isEnglish
                    ? 'No LLDP-configured interfaces'
                    : '还没有 LLDP 接口'
              }
              description={
                query
                  ? isEnglish
                    ? 'Try another search keyword.'
                    : '请尝试调整搜索关键词。'
                  : isEnglish
                    ? 'LLDP settings appear on layer3 or layer2 ethernet interfaces.'
                    : 'LLDP 配置出现在 layer3 或 layer2 的以太网接口上。'
              }
              action={
                query ? (
                  <Button variant="secondary" onClick={() => setQuery('')}>
                    {isEnglish ? 'Clear Search' : '清除搜索'}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <div className="table-wrap">
                <table className="data-table lldp-table">
                  <thead>
                    <tr>
                      <th>{isEnglish ? 'Interface' : '接口'}</th>
                      <th>{isEnglish ? 'Type' : '类型'}</th>
                      <th>LLDP</th>
                      <th>{isEnglish ? 'HA Pre-Negotiation' : 'HA 预协商'}</th>
                      <th>{isEnglish ? 'Mode' : '模式'}</th>
                      <th>{isEnglish ? 'Profile' : '配置文件'}</th>
                      <th>{isEnglish ? 'Total Transmitted' : '总发送'}</th>
                      <th>{isEnglish ? 'Dropped Transmit' : '发送丢弃'}</th>
                      <th>{isEnglish ? 'Total Received' : '总接收'}</th>
                      <th>{isEnglish ? 'Dropped TLV' : '丢弃 TLV'}</th>
                      <th>{isEnglish ? 'Errors' : '错误'}</th>
                      <th>{isEnglish ? 'Unrecognized' : '无法识别'}</th>
                      <th>{isEnglish ? 'Aged Out' : '老化'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageItems.map((row) => (
                      <tr key={row.name}>
                        <td>
                          <strong>{row.name}</strong>
                        </td>
                        <td>
                          <Badge tone={row.type === 'Layer3' ? 'blue' : 'violet'}>{row.type}</Badge>
                        </td>
                        <td>
                          <Checkbox
                            checked={row.enable}
                            readOnly
                            disabled
                            aria-label={`LLDP ${row.name}`}
                          />
                        </td>
                        <td>
                          <Checkbox
                            checked={row.preNegotiation}
                            readOnly
                            disabled
                            aria-label={`HA pre-negotiation ${row.name}`}
                          />
                        </td>
                        <td>{row.mode}</td>
                        <td>{row.profile || (isEnglish ? 'None' : '无')}</td>
                        <td>{row.totalTransmitted}</td>
                        <td>{row.droppedTransmit}</td>
                        <td>{row.totalReceived}</td>
                        <td>{row.droppedTlv}</td>
                        <td>{row.errors}</td>
                        <td>{row.unrecognized}</td>
                        <td>{row.agedOut}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
            </>
          )}
        </section>
      ) : (
        <section className="panel lldp-peers-panel">
          <EmptyState
            icon={<RadioTower size={26} />}
            title={isEnglish ? 'No LLDP peers are available' : '暂无可用的 LLDP 邻居'}
            description={
              isEnglish
                ? 'The configuration view does not load live LLDP neighbor data. Use the original WebUI for live neighbor details.'
                : '当前配置视图不加载 LLDP 邻居实时数据；实时邻居详情请使用原版 Web UI。'
            }
          />
        </section>
      )}

      <Drawer
        open={edit !== null}
        title={isEnglish ? 'LLDP General' : 'LLDP 常规'}
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={480}
        onClose={() => void requestClose()}
        footer={
          edit ? (
            <div className="lldp-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                loading={saving}
                disabled={saving || offline}
                onClick={() => void save()}
              >
                {isEnglish ? 'Save LLDP Settings' : '保存 LLDP 设置'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {edit ? (
          <div className="lldp-editor">
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <Checkbox
              checked={edit.enable}
              label={labels.enable}
              onChange={(event) => updateEdit({ enable: event.target.checked })}
            />
            <Field
              label={labels.transmitInterval}
              hint={isEnglish ? 'Integer between 1 and 3600; default 30.' : '1 到 3600 之间的整数，默认 30。'}
            >
              <TextInput
                value={edit.transmitInterval}
                inputMode="numeric"
                maxLength={4}
                spellCheck={false}
                onChange={(event) =>
                  updateEdit({ transmitInterval: event.target.value.replace(/[^\d]/g, '') })
                }
              />
            </Field>
            <Field
              label={labels.transmitDelay}
              hint={isEnglish ? 'Integer between 1 and 600; default 2.' : '1 到 600 之间的整数，默认 2。'}
            >
              <TextInput
                value={edit.transmitDelay}
                inputMode="numeric"
                maxLength={3}
                spellCheck={false}
                onChange={(event) =>
                  updateEdit({ transmitDelay: event.target.value.replace(/[^\d]/g, '') })
                }
              />
            </Field>
            <Field
              label={labels.holdTimeMultiple}
              hint={isEnglish ? 'Integer between 1 and 100; default 4.' : '1 到 100 之间的整数，默认 4。'}
            >
              <TextInput
                value={edit.holdTimeMultiple}
                inputMode="numeric"
                maxLength={3}
                spellCheck={false}
                onChange={(event) =>
                  updateEdit({ holdTimeMultiple: event.target.value.replace(/[^\d]/g, '') })
                }
              />
            </Field>
            <Field
              label={labels.notificationInterval}
              hint={isEnglish ? 'Integer between 1 and 3600; default 5.' : '1 到 3600 之间的整数，默认 5。'}
            >
              <TextInput
                value={edit.notificationInterval}
                inputMode="numeric"
                maxLength={4}
                spellCheck={false}
                onChange={(event) =>
                  updateEdit({ notificationInterval: event.target.value.replace(/[^\d]/g, '') })
                }
              />
            </Field>
            <div className="lldp-editor-note">
              {isEnglish
                ? 'Unknown LLDP settings such as tx-credit-max or reinit-delay are preserved when saving.'
                : '保存时会保留 tx-credit-max、reinit-delay 等未在界面中展示的 LLDP 设置。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
