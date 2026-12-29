import type { JSX, ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Plus, RefreshCw, Save, Trash2 } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  applyChoiceSelection,
  buildXPath,
  cloneElement,
  emptyElement,
  emptyRootForSteps,
  findElementAtPath,
  isMissingNodeError,
  parseConfigResponse,
  removeElementsAtPath,
  serializeElement,
  setElementTextAtPath
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { schemaPathToSteps } from '../lib/webuiConfig'
import {
  Badge,
  Button,
  Checkbox,
  Field,
  IconButton,
  Notice,
  PageHeader,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './HighAvailabilityPage.css'

type HaTabKey = 'general' | 'communications' | 'monitoring' | 'cluster'

const TABS: Array<{ key: HaTabKey; en: string; zh: string }> = [
  { key: 'general', en: 'General', zh: '常规' },
  { key: 'communications', en: 'HA Communications', zh: 'HA 通信' },
  { key: 'monitoring', en: 'Link and Path Monitoring', zh: '链路和路径监控' },
  { key: 'cluster', en: 'Cluster Config', zh: '集群配置' }
]

const HA_INTERFACE_CARDS: Array<{ key: string; en: string; zh: string }> = [
  { key: 'ha1', en: 'HA1', zh: 'HA1' },
  { key: 'ha1-backup', en: 'HA1 Backup', zh: 'HA1 备份' },
  { key: 'ha2', en: 'HA2', zh: 'HA2' },
  { key: 'ha2-backup', en: 'HA2 Backup', zh: 'HA2 备份' },
  { key: 'ha3', en: 'Packet Forwarding', zh: '数据包转发' },
  { key: 'ha4', en: 'HA4', zh: 'HA4' },
  { key: 'ha4-backup', en: 'HA4 Backup', zh: 'HA4 备份' }
]

const FAILURE_CONDITIONS = ['any', 'all']
const PASSIVE_LINK_STATES = ['shutdown', 'auto']
const SYNC_TRANSPORTS = ['ethernet', 'ip', 'udp']
const KEEP_ALIVE_ACTIONS = ['log-only', 'split-datapath']

const ACTIVE_ACTIVE_PATH = ['group', 'mode', 'choice', 'active-active']
const SESSION_OWNER_PATH = [...ACTIVE_ACTIVE_PATH, 'session-owner-selection', 'choice']
const SESSION_SETUP_PATH = [...SESSION_OWNER_PATH, 'first-packet', 'session-setup', 'choice']
const CLUSTER_MEMBERS_PATH = ['cluster', 'cluster-members']
const TIMERS_CHOICE_PATH = ['group', 'election-option', 'timers', 'choice']
const ADVANCED_TIMERS_PATH = [...TIMERS_CHOICE_PATH, 'advanced']

function readText(root: XmlElement | null, path: string[], fallback = ''): string {
  return findElementAtPath(root ?? emptyRootForSteps([]), path)?.text?.trim() ?? fallback
}

function readBool(root: XmlElement | null, path: string[], fallback = false): boolean {
  const value = readText(root, path, '')
  return value ? value === 'yes' : fallback
}

function setText(root: XmlElement, path: string[], value: string): void {
  const trimmed = value.trim()
  if (trimmed) setElementTextAtPath(root, path, trimmed)
  else removeElementsAtPath(root, path)
}

function setBool(root: XmlElement, path: string[], value: boolean): void {
  setElementTextAtPath(root, path, value ? 'yes' : 'no')
}

function entriesAt(root: XmlElement | null, path: string[]): XmlElement[] {
  return (findElementAtPath(root ?? emptyRootForSteps([]), path)?.children ?? []).filter(
    (child) => child.tag === 'entry'
  )
}

function setEntries(root: XmlElement, path: string[], entries: XmlElement[]): void {
  const array = findElementAtPath(root, path)
  if (array) {
    const next: XmlElement[] = []
    let inserted = false
    for (const child of array.children) {
      if (child.tag !== 'entry') {
        next.push(child)
        continue
      }
      if (!inserted) {
        next.push(...entries)
        inserted = true
      }
    }
    if (!inserted) next.push(...entries)
    array.children = next
  } else {
    const next = emptyElement(path[path.length - 1] ?? 'array')
    next.children = entries
    const parentPath = path.slice(0, -1)
    if (parentPath.length === 0) root.children.push(next)
    else {
      let parent = root
      for (const key of parentPath) {
        let child = parent.children.find((item) => item.tag === key)
        if (!child) {
          child = emptyElement(key)
          parent.children.push(child)
        }
        parent = child
      }
      parent.children.push(next)
    }
  }
}

function entryName(entry: XmlElement, fallback: string): string {
  return entry.attributes.name || fallback
}

function setEntryName(entry: XmlElement, value: string): void {
  entry.attributes.name = value.trim()
}

function makeEntry(base: string, existing: string[]): XmlElement {
  let index = 1
  let name = `${base}-${index}`
  while (existing.includes(name)) {
    index += 1
    name = `${base}-${index}`
  }
  return emptyElement('entry', { name })
}

function HaCard({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <section className="card ha-card">
      <div className="card-heading">
        <div>
          <h3>{title}</h3>
        </div>
      </div>
      <div className="ha-card-body">{children}</div>
    </section>
  )
}

export function HighAvailabilityPage(): JSX.Element {
  const { language, session, offline, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const label = useCallback((en: string, zh: string): string => (isEnglish ? en : zh), [isEnglish])
  const [active, setActive] = useState<HaTabKey>('general')
  const [tree, setTree] = useState<XmlElement | null>(null)
  const [sshTree, setSshTree] = useState<XmlElement | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [sshDirty, setSshDirty] = useState(false)
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const base = useMemo<PathStep[] | null>(
    () => schemaPathToSteps('devices.entry.deviceconfig.high-availability', vsys),
    [vsys]
  )
  const sshSteps = useMemo<PathStep[] | null>(
    () => schemaPathToSteps('devices.entry.deviceconfig.system.ssh.ha', vsys),
    [vsys]
  )
  const inputsDisabled = saving || offline

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        if (!base) return
        const empty = (failure: unknown): { raw: string } => {
          if (isMissingNodeError(failure)) return { raw: '' }
          throw failure
        }
        const [haResult, sshResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: buildXPath(base) })).catch(empty),
          sshSteps
            ? unwrap(window.pa.executeRawApi({ action: 'get', xpath: buildXPath(sshSteps) })).catch(
                empty
              )
            : Promise.resolve({ raw: '' })
        ])
        if (cancelled) return
        setTree(parseConfigResponse(haResult.raw, base) ?? emptyRootForSteps(base))
        setSshTree(
          sshSteps ? (parseConfigResponse(sshResult.raw, sshSteps) ?? emptyRootForSteps(sshSteps)) : null
        )
        setDirty(false)
        setSshDirty(false)
      } catch (loadError) {
        if (cancelled) return
        setError(messageOf(loadError))
        setTree(null)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [base, sshSteps, reloadKey])

  const update = useCallback(
    (mutator: (draft: XmlElement) => void, which: 'ha' | 'ssh' = 'ha'): void => {
      if (which === 'ssh') {
        setSshTree((current) => {
          if (!current) return current
          const draft = cloneElement(current)
          mutator(draft)
          return draft
        })
        setSshDirty(true)
        return
      }
      setTree((current) => {
        if (!current) return current
        const draft = cloneElement(current)
        mutator(draft)
        return draft
      })
      setDirty(true)
    },
    []
  )

  const reload = useCallback((): void => {
    setReloadKey((value) => value + 1)
  }, [])

  const requestReload = async (): Promise<void> => {
    if (loading || saving) return
    if (dirty || sshDirty) {
      const ok = await confirm({
        title: label('Discard unsaved changes?', '放弃未保存的修改？'),
        message: label(
          'Reloading high availability settings will discard your unsaved edits.',
          '重新加载高可用性设置将丢弃尚未保存的修改。'
        ),
        confirmLabel: label('Reload', '重新加载'),
        danger: true
      })
      if (!ok) return
    }
    reload()
  }

  const save = async (): Promise<void> => {
    if (!tree || saving || offline) return
    if (!dirty && !sshDirty) {
      notify(label('No changes to save.', '没有需要保存的修改。'), 'info')
      return
    }
    setSaving(true)
    try {
      if (dirty && base) {
        await unwrap(
          window.pa.executeRawApi({
            action: 'edit',
            xpath: buildXPath(base),
            element: serializeElement(tree)
          })
        )
      }
      if (sshDirty && sshSteps && sshTree) {
        await unwrap(
          window.pa.executeRawApi({
            action: 'edit',
            xpath: buildXPath(sshSteps),
            element: serializeElement(sshTree)
          })
        )
      }
      notify(
        label(
          'High availability settings saved to candidate configuration (not committed).',
          '高可用性设置已写入候选配置（尚未提交）。'
        ),
        'success'
      )
      setDirty(false)
      setSshDirty(false)
      reload()
    } catch (saveError) {
      notify(`${label('Save failed: ', '保存失败：')}${messageOf(saveError)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const field = (
    path: string[],
    labelText: string,
    which: 'ha' | 'ssh' = 'ha',
    defaultValue = ''
  ): JSX.Element => {
    const root = which === 'ssh' ? sshTree : tree
    return (
      <Field label={labelText}>
        <TextInput
          value={readText(root, path) || defaultValue}
          spellCheck={false}
          disabled={inputsDisabled}
          onChange={(event) => update((draft) => setText(draft, path, event.target.value), which)}
        />
      </Field>
    )
  }

  const numberField = (
    path: string[],
    labelText: string,
    which: 'ha' | 'ssh' = 'ha',
    defaultValue = ''
  ): JSX.Element => {
    const root = which === 'ssh' ? sshTree : tree
    return (
      <Field label={labelText}>
        <TextInput
          value={readText(root, path) || defaultValue}
          inputMode="numeric"
          pattern="[0-9]*"
          spellCheck={false}
          disabled={inputsDisabled}
          onChange={(event) =>
            update(
              (draft) => setText(draft, path, event.target.value.replace(/[^\d]/g, '')),
              which
            )
          }
        />
      </Field>
    )
  }

  const check = (
    path: string[],
    labelText: string,
    which: 'ha' | 'ssh' = 'ha',
    defaultValue = false
  ): JSX.Element => {
    const root = which === 'ssh' ? sshTree : tree
    return (
      <Checkbox
        label={labelText}
        checked={readBool(root, path, defaultValue)}
        disabled={inputsDisabled}
        onChange={(event) => update((draft) => setBool(draft, path, event.target.checked), which)}
      />
    )
  }

  const select = (
    path: string[],
    labelText: string,
    options: string[],
    which: 'ha' | 'ssh' = 'ha',
    fallback = ''
  ): JSX.Element => {
    const root = which === 'ssh' ? sshTree : tree
    const current = readText(root, path, fallback) || fallback
    const all = current && !options.includes(current) ? [...options, current] : options
    return (
      <Field label={labelText}>
        <SelectInput
          value={current}
          disabled={inputsDisabled}
          onChange={(event) => update((draft) => setText(draft, path, event.target.value), which)}
        >
          {all.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </SelectInput>
      </Field>
    )
  }

  const choiceSelect = (
    path: string[],
    labelText: string,
    options: string[],
    which: 'ha' | 'ssh' = 'ha',
    fallback = ''
  ): JSX.Element => {
    const root = which === 'ssh' ? sshTree : tree
    const node = findElementAtPath(root ?? emptyRootForSteps([]), path)
    const current = node?.children[0]?.tag || fallback
    return (
      <Field label={labelText}>
        <SelectInput
          value={current}
          disabled={inputsDisabled}
          onChange={(event) =>
            update((draft) => applyChoiceSelection(draft, path, options, event.target.value), which)
          }
        >
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </SelectInput>
      </Field>
    )
  }

  if (!base) {
    return (
      <div className="page ha-page">
        <PageHeader
          eyebrow={label('Device', '设备')}
          title={label('High Availability', '高可用性')}
        />
        <Notice tone="danger">
          {label(
            'Unable to map the High Availability scope.',
            '无法映射高可用性配置作用域。'
          )}
        </Notice>
      </div>
    )
  }

  const currentMode =
    tree && findElementAtPath(tree, ['group', 'mode', 'choice'])?.children[0]?.tag === 'active-active'
      ? 'active-active'
      : 'active-passive'
  const sessionOwner =
    (tree && findElementAtPath(tree, SESSION_OWNER_PATH)?.children[0]?.tag) || 'first-packet'
  const sessionSetup =
    (tree && findElementAtPath(tree, SESSION_SETUP_PATH)?.children[0]?.tag) || 'ip-modulo'
  const timerProfile =
    (tree && findElementAtPath(tree, TIMERS_CHOICE_PATH)?.children[0]?.tag) || 'recommended'

  const cardFields = (key: string): JSX.Element => {
    const prefix = ['interface', key]
    return (
      <>
        {field([...prefix, 'port'], label('Port', '端口'), 'ha', key === 'ha1' ? 'management' : '')}
        {key !== 'ha1' ? (
          <>
            {field([...prefix, 'ip-address'], label('IPv4/IPv6 Address', 'IPv4/IPv6 地址'))}
            {field([...prefix, 'netmask'], label('Netmask', '网络掩码'))}
            {field([...prefix, 'gateway'], label('Gateway', '网关'))}
          </>
        ) : null}
        {key === 'ha1'
          ? check(
              [...prefix, 'encryption', 'enabled'],
              label('Encryption Enabled', '启用加密')
            )
          : null}
        {key === 'ha1'
          ? numberField(
              [...prefix, 'monitor-hold-time'],
              label('Monitor Hold Time (ms)', '监控保持时间（毫秒）'),
              'ha',
              '3000'
            )
          : null}
      </>
    )
  }

  const generalContent = (
    <div className="ha-cards">
      <HaCard title={label('HA Pair Settings', 'HA 对设置')}>
        <div className="form-section-title">{label('Setup', '设置')}</div>
        <div className="form-stack ha-form">
          {check(['enabled'], label('Enable HA', '启用 HA'))}
          <div className="form-grid-2">
            {numberField(['group', 'group-id'], label('Group ID', '组 ID'))}
            {field(['group', 'description'], label('Description', '描述'))}
          </div>
          <Field label={label('Mode', '模式')}>
            <SelectInput
              value={currentMode}
              disabled={inputsDisabled}
              onChange={(event) =>
                update((draft) =>
                  applyChoiceSelection(
                    draft,
                    ['group', 'mode', 'choice'],
                    ['active-passive', 'active-active'],
                    event.target.value
                  )
                )
              }
            >
              <option value="active-passive">
                {label('active-passive', '主备（active-passive）')}
              </option>
              <option value="active-active">
                {label('active-active', '双主（active-active）')}
              </option>
            </SelectInput>
          </Field>
          {check(
            ['group', 'configuration-synchronization', 'enabled'],
            label('Enable Config Sync', '启用配置同步'),
            'ha',
            true
          )}
          <div className="form-grid-2">
            {field(['group', 'peer-ip'], label('Peer HA1 IP Address', '对端 HA1 IP 地址'))}
            {field(
              ['group', 'peer-ip-backup'],
              label('Backup Peer HA1 IP Address', '备份对端 HA1 IP 地址')
            )}
          </div>
        </div>

        <div className="form-section-title">{label('Active/Passive Settings', '主备设置')}</div>
        <div className="form-stack ha-form">
          <div className="form-grid-2">
            {select(
              ['group', 'mode', 'choice', 'active-passive', 'passive-link-state'],
              label('Passive Link State', '被动链路状态'),
              PASSIVE_LINK_STATES,
              'ha',
              'shutdown'
            )}
            {numberField(
              ['group', 'mode', 'choice', 'active-passive', 'monitor-fail-hold-down-time'],
              label('Monitor Fail Hold Down Time (min)', '监控失败保持时间（分钟）'),
              'ha',
              '1'
            )}
          </div>
        </div>

        <div className="form-section-title">{label('Election Settings', '选举设置')}</div>
        <div className="form-stack ha-form">
          {numberField(
            ['group', 'election-option', 'device-priority'],
            label('Device Priority', '设备优先级'),
            'ha',
            '100'
          )}
          <div className="ha-check-group">
            {check(['group', 'election-option', 'preemptive'], label('Preemptive', '抢占'))}
            {check(['group', 'election-option', 'heartbeat-backup'], label('Heartbeat Backup', '心跳备份'))}
          </div>
        </div>

        <div className="form-section-title">{label('HA Timers', 'HA 定时器')}</div>
        <div className="form-stack ha-form">
          <Field label={label('Timer Profile', '定时器配置文件')}>
            <SelectInput
              value={timerProfile}
              disabled={inputsDisabled}
              onChange={(event) =>
                update((draft) =>
                  applyChoiceSelection(
                    draft,
                    TIMERS_CHOICE_PATH,
                    ['recommended', 'aggressive', 'advanced'],
                    event.target.value
                  )
                )
              }
            >
              <option value="recommended">{label('Recommended', '推荐')}</option>
              <option value="aggressive">{label('Aggressive', '激进')}</option>
              <option value="advanced">{label('Advanced (custom)', '高级（自定义）')}</option>
            </SelectInput>
          </Field>
          {timerProfile === 'advanced' ? (
            <>
              <div className="form-grid-2">
                {numberField(
                  [...ADVANCED_TIMERS_PATH, 'promotion-hold-time'],
                  label('Promotion Hold Time (ms)', '提升保持时间（毫秒）'),
                  'ha',
                  '2000'
                )}
                {numberField(
                  [...ADVANCED_TIMERS_PATH, 'hello-interval'],
                  label('Hello Interval (ms)', 'Hello 间隔（毫秒）'),
                  'ha',
                  '8000'
                )}
                {numberField(
                  [...ADVANCED_TIMERS_PATH, 'heartbeat-interval'],
                  label('Heartbeat Interval (ms)', '心跳间隔（毫秒）'),
                  'ha',
                  '2000'
                )}
                {field(
                  [...ADVANCED_TIMERS_PATH, 'flap-max'],
                  label('Flap Max', '最大抖动次数'),
                  'ha',
                  '3'
                )}
                {numberField(
                  [...ADVANCED_TIMERS_PATH, 'preemption-hold-time'],
                  label('Preemption Hold Time (min)', '抢占保持时间（分钟）'),
                  'ha',
                  '1'
                )}
                {numberField(
                  [...ADVANCED_TIMERS_PATH, 'monitor-fail-hold-up-time'],
                  label('Monitor Fail Hold Up Time (ms)', '监控失败保持时间（毫秒）'),
                  'ha',
                  '0'
                )}
                {numberField(
                  [...ADVANCED_TIMERS_PATH, 'additional-master-hold-up-time'],
                  label('Additional Master Hold Up Time (ms)', '额外主设备保持时间（毫秒）'),
                  'ha',
                  '500'
                )}
              </div>
              <p className="ha-note">
                {label(
                  'Advanced timer values are written under group/election-option/timers/choice/advanced; other HA settings are preserved.',
                  '高级定时器值写入 group/election-option/timers/choice/advanced，其他 HA 设置会原样保留。'
                )}
              </p>
            </>
          ) : (
            <p className="ha-note">
              {label(
                'The timer profile is stored under group/election-option/timers/choice. Switching away from Advanced removes the custom timer values.',
                '定时器配置文件保存在 group/election-option/timers/choice；切换到非高级模式会移除自定义定时器值。'
              )}
            </p>
          )}
        </div>

        <div className="form-section-title">
          {label('SSH HA Profile Setting', 'SSH HA 配置文件设置')}
        </div>
        <div className="form-stack ha-form">
          {field(['ha-profile'], label('HA Profile', 'HA 配置文件'), 'ssh')}
        </div>
      </HaCard>

      <HaCard title={label('Clustering Settings', '集群设置')}>
        <div className="form-stack ha-form">
          {check(['cluster', 'enabled'], label('Enable Cluster Participation', '启用集群参与'))}
          <div className="form-grid-2">
            {numberField(['cluster', 'cluster-id'], label('Cluster ID', '集群 ID'))}
            {field(['cluster', 'description'], label('Cluster Description', '集群描述'))}
          </div>
          <div className="form-grid-2">
            {numberField(
              ['cluster', 'cluster-synchronization-timeout'],
              label('Cluster Synchronization Timeout (min)', '集群同步超时（分钟）'),
              'ha',
              '0'
            )}
            {numberField(
              ['cluster', 'monitor-fail-hold-down-time'],
              label('Monitor Fail Holddown Time (min)', '监控失败保持时间（分钟）'),
              'ha',
              '1'
            )}
          </div>
          <p className="ha-note">
            {label(
              'Existing link/path groups are preserved; cluster members are edited on Cluster Config.',
              '现有链路/路径组会保留；集群成员在“集群配置”页签编辑。'
            )}
          </p>
        </div>
      </HaCard>
    </div>
  )

  const communicationsContent = (
    <div className="ha-interface-cards">
      {HA_INTERFACE_CARDS.map((card) => (
        <HaCard key={card.key} title={isEnglish ? card.en : card.zh}>
          {card.key === 'ha3' ? (
            <div className="form-stack ha-form">
              {field(['interface', 'ha3', 'port'], label('HA3 Interface', 'HA3 接口'))}
              <div className="ha-check-group">
                {check(
                  [
                    ...ACTIVE_ACTIVE_PATH,
                    'network-configuration',
                    'sync',
                    'virtual-router'
                  ],
                  label('VR Sync', '虚拟路由器同步')
                )}
                {check(
                  [...ACTIVE_ACTIVE_PATH, 'network-configuration', 'sync', 'qos'],
                  label('QoS Sync', 'QoS 同步')
                )}
              </div>
              {numberField(
                [...ACTIVE_ACTIVE_PATH, 'tentative-hold-time'],
                label('Tentative Hold Time (sec)', '暂定保持时间（秒）'),
                'ha',
                '60'
              )}
              {choiceSelect(
                SESSION_OWNER_PATH,
                label('Session Owner Selection', '会话所有者选择'),
                ['primary-device', 'first-packet'],
                'ha',
                'first-packet'
              )}
              {sessionOwner === 'first-packet'
                ? choiceSelect(
                    SESSION_SETUP_PATH,
                    label('Session Setup', '会话建立'),
                    ['primary-device', 'first-packet', 'ip-modulo', 'ip-hash'],
                    'ha',
                    'ip-modulo'
                  )
                : null}
              {sessionOwner === 'first-packet' && sessionSetup === 'ip-hash' ? (
                <>
                  {select(
                    [...SESSION_SETUP_PATH, 'ip-hash', 'hash-key'],
                    label('Hash Key', '哈希键'),
                    ['source', 'source-and-destination'],
                    'ha',
                    'source-and-destination'
                  )}
                  {numberField(
                    [...SESSION_SETUP_PATH, 'ip-hash', 'hash-seed'],
                    label('Hash Seed', '哈希种子'),
                    'ha',
                    '0'
                  )}
                </>
              ) : null}
              <p className="ha-note">
                {label(
                  'Active-active device ID, logical-router sync, virtual addresses and other hidden fields are preserved.',
                  '双主的设备 ID、逻辑路由器同步、虚拟地址等未显示字段会原样保留。'
                )}
              </p>
            </div>
          ) : (
            <div className="form-stack ha-form">
              {cardFields(card.key)}
              {card.key === 'ha2' ? (
                <>
                  {check(
                    ['group', 'state-synchronization', 'enabled'],
                    label('Enable Session Synchronization', '启用会话同步'),
                    'ha',
                    true
                  )}
                  {select(
                    ['group', 'state-synchronization', 'transport'],
                    label('Transport', '传输'),
                    SYNC_TRANSPORTS,
                    'ha',
                    'ethernet'
                  )}
                  {check(
                    ['group', 'state-synchronization', 'ha2-keep-alive', 'enabled'],
                    label('Enable HA2 Keep-alive', '启用 HA2 保活')
                  )}
                  <div className="form-grid-2">
                    {select(
                      ['group', 'state-synchronization', 'ha2-keep-alive', 'action'],
                      label('Keep-alive Action', '保活动作'),
                      KEEP_ALIVE_ACTIONS,
                      'ha',
                      'log-only'
                    )}
                    {numberField(
                      ['group', 'state-synchronization', 'ha2-keep-alive', 'threshold'],
                      label('Threshold (ms)', '阈值（毫秒）'),
                      'ha',
                      '10000'
                    )}
                  </div>
                </>
              ) : null}
            </div>
          )}
        </HaCard>
      ))}
    </div>
  )

  const monitoringContent = (
    <div className="ha-cards">
      <HaCard title={label('Link Monitoring', '链路监控')}>
        <div className="form-stack ha-form">
          {check(
            ['group', 'monitoring', 'link-monitoring', 'enabled'],
            label('Enabled', '启用'),
            'ha',
            true
          )}
          {select(
            ['group', 'monitoring', 'link-monitoring', 'failure-condition'],
            label('Failure Condition', '失败条件'),
            FAILURE_CONDITIONS,
            'ha',
            'any'
          )}
          <p className="ha-note">
            {label(
              'Existing link groups are preserved unchanged.',
              '现有链路组配置会原样保留。'
            )}
          </p>
        </div>
      </HaCard>
      <HaCard title={label('Path Monitoring', '路径监控')}>
        <div className="form-stack ha-form">
          {check(
            ['group', 'monitoring', 'path-monitoring', 'enabled'],
            label('Enabled', '启用'),
            'ha',
            true
          )}
          {select(
            ['group', 'monitoring', 'path-monitoring', 'failure-condition'],
            label('Failure Condition', '失败条件'),
            FAILURE_CONDITIONS,
            'ha',
            'any'
          )}
          <p className="ha-note">
            {label(
              'Existing path groups are preserved unchanged.',
              '现有路径组配置会原样保留。'
            )}
          </p>
        </div>
      </HaCard>
    </div>
  )

  const clusterMembers = entriesAt(tree, CLUSTER_MEMBERS_PATH)

  const updateMember = (index: number, mutate: (entry: XmlElement) => void): void => {
    update((draft) => {
      const list = entriesAt(draft, CLUSTER_MEMBERS_PATH)
      const current = list[index]
      if (!current) return
      const next = cloneElement(current)
      mutate(next)
      list[index] = next
      setEntries(draft, CLUSTER_MEMBERS_PATH, list)
    })
  }

  const clusterContent = (
    <div className="ha-cards">
      <HaCard title={label('Cluster Members', '集群成员')}>
        <div className="table-wrap">
          <table className="data-table ha-cluster-table">
            <thead>
              <tr>
                <th>{label('Cluster Device ID', '集群设备 ID')}</th>
                <th>{label('HA4 IPv4/IPv6 Address', 'HA4 IPv4/IPv6 地址')}</th>
                <th>{label('HA4-Backup IPv4/IPv6 Address', 'HA4 备份 IPv4/IPv6 地址')}</th>
                <th>{label('Session Synchronization', '会话同步')}</th>
                <th>{label('Description', '描述')}</th>
                <th className="col-actions">{label('Actions', '操作')}</th>
              </tr>
            </thead>
            <tbody>
              {clusterMembers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="ha-cluster-empty">
                    {label('No cluster members configured.', '尚未配置集群成员。')}
                  </td>
                </tr>
              ) : (
                clusterMembers.map((entry, index) => (
                  <tr key={`cluster-${index}`}>
                    <td>
                      <TextInput
                        value={entryName(entry, `device-${index}`)}
                        aria-label={label('Cluster Device ID', '集群设备 ID')}
                        disabled={inputsDisabled}
                        spellCheck={false}
                        onChange={(event) =>
                          updateMember(index, (item) => setEntryName(item, event.target.value))
                        }
                      />
                    </td>
                    <td>
                      <TextInput
                        value={readText(entry, ['ha4-ip-address'])}
                        aria-label={label('HA4 IPv4/IPv6 Address', 'HA4 IPv4/IPv6 地址')}
                        disabled={inputsDisabled}
                        spellCheck={false}
                        onChange={(event) =>
                          updateMember(index, (item) =>
                            setText(item, ['ha4-ip-address'], event.target.value)
                          )
                        }
                      />
                    </td>
                    <td>
                      <TextInput
                        value={readText(entry, ['ha4-backup-ip-address'])}
                        aria-label={label(
                          'HA4-Backup IPv4/IPv6 Address',
                          'HA4 备份 IPv4/IPv6 地址'
                        )}
                        disabled={inputsDisabled}
                        spellCheck={false}
                        onChange={(event) =>
                          updateMember(index, (item) =>
                            setText(item, ['ha4-backup-ip-address'], event.target.value)
                          )
                        }
                      />
                    </td>
                    <td className="ha-cluster-check">
                      <Checkbox
                        checked={readText(entry, ['session-synchronization']) !== 'disabled'}
                        aria-label={label('Session Synchronization', '会话同步')}
                        disabled={inputsDisabled}
                        onChange={(event) =>
                          updateMember(index, (item) =>
                            setText(
                              item,
                              ['session-synchronization'],
                              event.target.checked ? 'enabled' : 'disabled'
                            )
                          )
                        }
                      />
                    </td>
                    <td>
                      <TextInput
                        value={readText(entry, ['comments'])}
                        aria-label={label('Description', '描述')}
                        disabled={inputsDisabled}
                        spellCheck={false}
                        onChange={(event) =>
                          updateMember(index, (item) => setText(item, ['comments'], event.target.value))
                        }
                      />
                    </td>
                    <td className="col-actions">
                      <div className="row-actions">
                        <IconButton
                          label={label('Delete', '删除')}
                          tone="danger"
                          disabled={inputsDisabled}
                          onClick={() =>
                            update((draft) =>
                              setEntries(
                                draft,
                                CLUSTER_MEMBERS_PATH,
                                entriesAt(draft, CLUSTER_MEMBERS_PATH).filter(
                                  (_, itemIndex) => itemIndex !== index
                                )
                              )
                            )
                          }
                        >
                          <Trash2 size={16} />
                        </IconButton>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="ha-table-actions">
          <Button
            variant="secondary"
            icon={<Plus size={15} />}
            disabled={inputsDisabled}
            onClick={() =>
              update((draft) => {
                const list = entriesAt(draft, CLUSTER_MEMBERS_PATH)
                const item = makeEntry(
                  'device',
                  list.map((entry) => entryName(entry, ''))
                )
                setText(item, ['session-synchronization'], 'enabled')
                setEntries(draft, CLUSTER_MEMBERS_PATH, [...list, item])
              })
            }
          >
            {label('Add', '添加')}
          </Button>
        </div>
        <p className="ha-note">
          {label(
            'Cluster IDs, HA4 addresses and session synchronization are written to cluster/cluster-members. Other fields are preserved.',
            '集群 ID、HA4 地址和会话同步写入 cluster/cluster-members，其他字段会原样保留。'
          )}
        </p>
      </HaCard>
    </div>
  )

  const activeContent =
    active === 'general'
      ? generalContent
      : active === 'communications'
        ? communicationsContent
        : active === 'monitoring'
          ? monitoringContent
          : clusterContent

  return (
    <div className="page ha-page">
      <PageHeader
        eyebrow={label('Device', '设备')}
        title={label('High Availability', '高可用性')}
        description={label(
          'Configure HA pair settings, HA communications, link and path monitoring and cluster membership. Changes are written to the candidate configuration and take effect after commit.',
          '配置 HA 对设置、HA 通信、链路和路径监控以及集群成员。修改写入候选配置，提交后生效。'
        )}
        actions={
          <div className="config-page-actions">
            {dirty || sshDirty ? (
              <Badge tone="amber">{label('Unsaved changes', '未保存的修改')}</Badge>
            ) : null}
            <Button
              variant="secondary"
              icon={<RefreshCw size={16} />}
              onClick={() => void requestReload()}
              disabled={loading || saving}
            >
              {label('Reload', '重新加载')}
            </Button>
            <Button
              variant="primary"
              icon={<Save size={16} />}
              onClick={() => void save()}
              loading={saving}
              disabled={offline || loading || (!dirty && !sshDirty)}
            >
              {label('Save', '保存')}
            </Button>
          </div>
        }
      />

      <div
        className="segmented ha-tabs"
        role="tablist"
        aria-label={label('High Availability sections', '高可用性页签')}
      >
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active === tab.key}
            className={active === tab.key ? 'is-active' : ''}
            onClick={() => setActive(tab.key)}
          >
            {isEnglish ? tab.en : tab.zh}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="panel ha-loading">
          <SkeletonRows rows={10} />
        </div>
      ) : error ? (
        <Notice tone="danger">
          <span>
            {label(
              'Failed to load high availability settings: ',
              '高可用性设置读取失败：'
            )}
            {error}
          </span>
          <button
            type="button"
            className="text-link ha-retry"
            onClick={reload}
            disabled={saving}
          >
            {label('Retry', '重试')}
          </button>
        </Notice>
      ) : (
        activeContent
      )}
    </div>
  )
}
