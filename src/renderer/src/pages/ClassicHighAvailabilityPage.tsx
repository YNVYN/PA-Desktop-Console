import type { JSX, ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { applyChoiceSelection, buildXPath, cloneElement, emptyElement, emptyRootForSteps, findElementAtPath, isMissingNodeError, parseConfigResponse, removeElementsAtPath, serializeElement, setElementTextAtPath } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { schemaPathToSteps } from '../lib/webuiConfig'
import { CwActionBar, CwFormRow, CwPageTabs } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDeviceAdmin.css'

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
  return (findElementAtPath(root ?? emptyRootForSteps([]), path)?.children ?? []).filter((child) => child.tag === 'entry')
}
function setEntries(root: XmlElement, path: string[], entries: XmlElement[]): void {
  const array = findElementAtPath(root, path)
  if (array) {
    const next: XmlElement[] = []
    let inserted = false
    for (const child of array.children) {
      if (child.tag !== 'entry') { next.push(child); continue }
      if (!inserted) { next.push(...entries); inserted = true }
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
        if (!child) { child = emptyElement(key); parent.children.push(child) }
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
  while (existing.includes(name)) { index += 1; name = `${base}-${index}` }
  return emptyElement('entry', { name })
}
function AdminCard({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <section className="cwui-admin-card">
      <header className="cwui-admin-card-title">{title}</header>
      <div className="cwui-admin-card-body">{children}</div>
    </section>
  )
}

export function ClassicHighAvailabilityPage(): JSX.Element {
  const { language, session, offline, notify } = useApp()
  const isEnglish = language === 'en'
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
  const base = useMemo<PathStep[] | null>(() => schemaPathToSteps('devices.entry.deviceconfig.high-availability', vsys), [vsys])
  const sshSteps = useMemo<PathStep[] | null>(() => schemaPathToSteps('devices.entry.deviceconfig.system.ssh.ha', vsys), [vsys])
  const label = (en: string, zh: string): string => (isEnglish ? en : zh)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        if (!base) throw new Error(isEnglish ? 'Unable to map the High Availability scope.' : '无法映射高可用性配置作用域。')
        const empty = (failure: unknown) => { if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }; throw failure }
        const [haResult, sshResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: buildXPath(base) })).catch(empty),
          sshSteps ? unwrap(window.pa.executeRawApi({ action: 'get', xpath: buildXPath(sshSteps) })).catch(empty) : Promise.resolve({ raw: '' })
        ])
        if (cancelled) return
        setTree(parseConfigResponse(haResult.raw, base) ?? emptyRootForSteps(base))
        setSshTree(sshSteps ? (parseConfigResponse(sshResult.raw, sshSteps) ?? emptyRootForSteps(sshSteps)) : null)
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
    return () => { cancelled = true }
  }, [base, sshSteps, reloadKey, isEnglish])

  const update = useCallback((mutator: (draft: XmlElement) => void, which: 'ha' | 'ssh' = 'ha'): void => {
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
  }, [])

  const save = async (): Promise<void> => {
    if (!tree || saving || offline) return
    if (!dirty && !sshDirty) {
      notify(isEnglish ? 'No changes to save.' : '没有需要保存的修改。', 'info')
      return
    }
    setSaving(true)
    try {
      if (dirty && base) {
        await unwrap(window.pa.executeRawApi({ action: 'edit', xpath: buildXPath(base), element: serializeElement(tree) }))
      }
      if (sshDirty && sshSteps && sshTree) {
        await unwrap(window.pa.executeRawApi({ action: 'edit', xpath: buildXPath(sshSteps), element: serializeElement(sshTree) }))
      }
      notify(isEnglish ? 'High availability settings saved to candidate configuration (not committed).' : '高可用性设置已写入候选配置（尚未提交）。', 'success')
      setDirty(false)
      setSshDirty(false)
      setReloadKey((value) => value + 1)
    } catch (saveError) {
      notify(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const field = (path: string[], labelText: string, which: 'ha' | 'ssh' = 'ha', defaultValue = ''): JSX.Element => {
    const root = which === 'ssh' ? sshTree : tree
    return (
      <CwFormRow label={labelText}>
        <input
          className="cwui-input"
          value={readText(root, path) || defaultValue}
          spellCheck={false}
          onChange={(event) => update((draft) => setText(draft, path, event.target.value), which)}
        />
      </CwFormRow>
    )
  }

  const numberField = (path: string[], labelText: string, which: 'ha' | 'ssh' = 'ha', defaultValue = ''): JSX.Element => {
    const root = which === 'ssh' ? sshTree : tree
    return (
      <CwFormRow label={labelText}>
        <input
          className="cwui-input"
          value={readText(root, path) || defaultValue}
          inputMode="numeric"
          onChange={(event) => update((draft) => setText(draft, path, event.target.value.replace(/[^\d]/g, '')), which)}
        />
      </CwFormRow>
    )
  }

  const check = (path: string[], labelText: string, which: 'ha' | 'ssh' = 'ha', defaultValue = false): JSX.Element => {
    const root = which === 'ssh' ? sshTree : tree
    return (
      <CwFormRow label={labelText}>
        <label className="cwui-check">
          <input type="checkbox" checked={readBool(root, path, defaultValue)} onChange={(event) => update((draft) => setBool(draft, path, event.target.checked), which)} />
          <span>{labelText}</span>
        </label>
      </CwFormRow>
    )
  }

  const select = (path: string[], labelText: string, options: string[], which: 'ha' | 'ssh' = 'ha', fallback = ''): JSX.Element => {
    const root = which === 'ssh' ? sshTree : tree
    const current = readText(root, path, fallback) || fallback
    const all = current && !options.includes(current) ? [...options, current] : options
    return (
      <CwFormRow label={labelText}>
        <select className="cwui-select" value={current} onChange={(event) => update((draft) => setText(draft, path, event.target.value), which)}>
          {all.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      </CwFormRow>
    )
  }

  const choiceSelect = (path: string[], labelText: string, options: string[], which: 'ha' | 'ssh' = 'ha', fallback = ''): JSX.Element => {
    const root = which === 'ssh' ? sshTree : tree
    const node = findElementAtPath(root ?? emptyRootForSteps([]), path)
    const current = node?.children[0]?.tag || fallback
    return (
      <CwFormRow label={labelText}>
        <select className="cwui-select" value={current} onChange={(event) => update((draft) => applyChoiceSelection(draft, path, options, event.target.value), which)}>
          {options.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      </CwFormRow>
    )
  }

  if (!base) {
    return (
      <div className="cwui-page cwui-device-admin-page">
        <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Unable to map the High Availability scope.' : '无法映射高可用性配置作用域。'}</div>
      </div>
    )
  }

  const modePath = ['group', 'mode', 'choice']
  const currentMode = tree && findElementAtPath(tree, modePath)?.children[0]?.tag === 'active-active' ? 'active-active' : 'active-passive'
  const activeActivePath = ['group', 'mode', 'choice', 'active-active']
  const sessionOwner = (tree && findElementAtPath(tree, [...activeActivePath, 'session-owner-selection', 'choice'])?.children[0]?.tag) || 'first-packet'
  const sessionSetup = (tree && findElementAtPath(tree, [...activeActivePath, 'first-packet', 'session-setup', 'choice'])?.children[0]?.tag) || 'ip-modulo'
  const generalContent = (
    <div className="cwui-admin-cards cwui-ha-cards">
      <AdminCard title={label('HA Pair Settings', 'HA 对设置')}>
        <div className="cwui-admin-subcard-title">{label('Setup', '设置')}</div>
        {check(['enabled'], label('Enable HA', '启用 HA'))}
        {numberField(['group', 'group-id'], label('Group ID', '组 ID'))}
        {field(['group', 'description'], label('Description', '描述'))}
        <CwFormRow label={label('Mode', '模式')}>
          <select
            className="cwui-select"
            value={currentMode}
            onChange={(event) => update((draft) => applyChoiceSelection(draft, modePath, ['active-passive', 'active-active'], event.target.value))}
          >
            <option value="active-passive">{isEnglish ? 'active-passive' : '主备（active-passive）'}</option>
            <option value="active-active">{isEnglish ? 'active-active' : '双主（active-active）'}</option>
          </select>
        </CwFormRow>
        {check(['group', 'configuration-synchronization', 'enabled'], label('Enable Config Sync', '启用配置同步'), 'ha', true)}
        {field(['group', 'peer-ip'], label('Peer HA1 IP Address', '对端 HA1 IP 地址'))}
        {field(['group', 'peer-ip-backup'], label('Backup Peer HA1 IP Address', '备份对端 HA1 IP 地址'))}
        <div className="cwui-admin-subcard-title">{label('Active/Passive Settings', '主备设置')}</div>
        {select(['group', 'mode', 'choice', 'active-passive', 'passive-link-state'], label('Passive Link State', '被动链路状态'), PASSIVE_LINK_STATES, 'ha', 'shutdown')}
        {numberField(['group', 'mode', 'choice', 'active-passive', 'monitor-fail-hold-down-time'], label('Monitor Fail Hold Down Time (min)', '监控失败保持时间（分钟）'), 'ha', '1')}
        <div className="cwui-admin-subcard-title">{label('Election Settings', '选举设置')}</div>
        {numberField(['group', 'election-option', 'device-priority'], label('Device Priority', '设备优先级'), 'ha', '100')}
        {check(['group', 'election-option', 'preemptive'], label('Preemptive', '抢占'))}
        {check(['group', 'election-option', 'heartbeat-backup'], label('Heartbeat Backup', '心跳备份'))}
        <div className="cwui-admin-subcard-title">{label('SSH HA Profile Setting', 'SSH HA 配置文件设置')}</div>
        {field(['ha-profile'], label('HA Profile', 'HA 配置文件'), 'ssh')}
      </AdminCard>
      <AdminCard title={label('Clustering Settings', '集群设置')}>
        {check(['cluster', 'enabled'], label('Enable Cluster Participation', '启用集群参与'))}
        {numberField(['cluster', 'cluster-id'], label('Cluster ID', '集群 ID'))}
        {field(['cluster', 'description'], label('Cluster Description', '集群描述'))}
        {numberField(['cluster', 'cluster-synchronization-timeout'], label('Cluster Synchronization Timeout (min)', '集群同步超时（分钟）'), 'ha', '0')}
        {numberField(['cluster', 'monitor-fail-hold-down-time'], label('Monitor Fail Holddown Time (min)', '监控失败保持时间（分钟）'), 'ha', '1')}
        <div className="cwui-form-note">{isEnglish ? 'Existing link/path groups are preserved; cluster members are edited on Cluster Config.' : '现有链路/路径组会保留；集群成员在“集群配置”页签编辑。'}</div>
      </AdminCard>
    </div>
  )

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
        {key === 'ha1' ? check([...prefix, 'encryption', 'enabled'], label('Encryption Enabled', '启用加密')) : null}
        {key === 'ha1' ? numberField([...prefix, 'monitor-hold-time'], label('Monitor Hold Time (ms)', '监控保持时间（毫秒）'), 'ha', '3000') : null}
      </>
    )
  }

  const communicationsContent = (
    <div className="cwui-admin-cards cwui-ha-interface-cards">
      {HA_INTERFACE_CARDS.map((card) => (
        <AdminCard key={card.key} title={isEnglish ? card.en : card.zh}>
          {card.key === 'ha3' ? (
            <>
              {field(['interface', 'ha3', 'port'], label('HA3 Interface', 'HA3 接口'))}
              {check(['group', 'mode', 'choice', 'active-active', 'network-configuration', 'sync', 'virtual-router'], label('VR Sync', '虚拟路由器同步'))}
              {check(['group', 'mode', 'choice', 'active-active', 'network-configuration', 'sync', 'qos'], label('QoS Sync', 'QoS 同步'))}
              {numberField(['group', 'mode', 'choice', 'active-active', 'tentative-hold-time'], label('Tentative Hold Time (sec)', '暂定保持时间（秒）'), 'ha', '60')}
              {choiceSelect(['group', 'mode', 'choice', 'active-active', 'session-owner-selection', 'choice'], label('Session Owner Selection', '会话所有者选择'), ['primary-device', 'first-packet'], 'ha', 'first-packet')}
              {sessionOwner === 'first-packet' ? choiceSelect(['group', 'mode', 'choice', 'active-active', 'session-owner-selection', 'choice', 'first-packet', 'session-setup', 'choice'], label('Session Setup', '会话建立'), ['primary-device', 'first-packet', 'ip-modulo', 'ip-hash'], 'ha', 'ip-modulo') : null}
              {sessionOwner === 'first-packet' && sessionSetup === 'ip-hash' ? (
                <>
                  {select(['group', 'mode', 'choice', 'active-active', 'session-owner-selection', 'choice', 'first-packet', 'session-setup', 'choice', 'ip-hash', 'hash-key'], label('Hash Key', '哈希键'), ['source', 'source-and-destination'], 'ha', 'source-and-destination')}
                  {numberField(['group', 'mode', 'choice', 'active-active', 'session-owner-selection', 'choice', 'first-packet', 'session-setup', 'choice', 'ip-hash', 'hash-seed'], label('Hash Seed', '哈希种子'), 'ha', '0')}
                </>
              ) : null}
              <div className="cwui-form-note">{isEnglish ? 'Active-active device ID, logical-router sync, virtual addresses and other hidden fields are preserved.' : '双主的设备 ID、逻辑路由器同步、虚拟地址等未显示字段会原样保留。'}</div>
            </>
          ) : (
            <>
              {cardFields(card.key)}
              {card.key === 'ha2' ? (
                <>
                  {check(['group', 'state-synchronization', 'enabled'], label('Enable Session Synchronization', '启用会话同步'), 'ha', true)}
                  {select(['group', 'state-synchronization', 'transport'], label('Transport', '传输'), SYNC_TRANSPORTS, 'ha', 'ethernet')}
                  {check(['group', 'state-synchronization', 'ha2-keep-alive', 'enabled'], label('Enable HA2 Keep-alive', '启用 HA2 保活'))}
                  {select(['group', 'state-synchronization', 'ha2-keep-alive', 'action'], label('Keep-alive Action', '保活动作'), KEEP_ALIVE_ACTIONS, 'ha', 'log-only')}
                  {numberField(['group', 'state-synchronization', 'ha2-keep-alive', 'threshold'], label('Threshold (ms)', '阈值（毫秒）'), 'ha', '10000')}
                </>
              ) : null}
            </>
          )}
        </AdminCard>
      ))}
    </div>
  )

  const monitoringContent = (
    <div className="cwui-admin-cards cwui-ha-cards">
      <AdminCard title={label('Link Monitoring', '链路监控')}>
        {check(['group', 'monitoring', 'link-monitoring', 'enabled'], label('Enabled', '启用'), 'ha', true)}
        {select(['group', 'monitoring', 'link-monitoring', 'failure-condition'], label('Failure Condition', '失败条件'), FAILURE_CONDITIONS, 'ha', 'any')}
        <div className="cwui-form-note">{isEnglish ? 'Existing link groups are preserved unchanged.' : '现有链路组配置会原样保留。'}</div>
      </AdminCard>
      <AdminCard title={label('Path Monitoring', '路径监控')}>
        {check(['group', 'monitoring', 'path-monitoring', 'enabled'], label('Enabled', '启用'), 'ha', true)}
        {select(['group', 'monitoring', 'path-monitoring', 'failure-condition'], label('Failure Condition', '失败条件'), FAILURE_CONDITIONS, 'ha', 'any')}
        <div className="cwui-form-note">{isEnglish ? 'Existing path groups are preserved unchanged.' : '现有路径组配置会原样保留。'}</div>
      </AdminCard>
    </div>
  )

  const clusterContent = (
    <div className="cwui-admin-cards cwui-ha-cards">
      <AdminCard title={label('Cluster Members', '集群成员')}>
        <div className="cwui-table-wrap">
          <table className="cwui-auth-grid cwui-ha-cluster-grid">
            <thead>
              <tr>
                <th>{label('Cluster Device ID', '集群设备 ID')}</th>
                <th>{label('HA4 IPv4/IPv6 Address', 'HA4 IPv4/IPv6 地址')}</th>
                <th>{label('HA4-Backup IPv4/IPv6 Address', 'HA4 备份 IPv4/IPv6 地址')}</th>
                <th>{label('Session Synchronization', '会话同步')}</th>
                <th>{label('Description', '描述')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {entriesAt(tree, ['cluster', 'cluster-members']).length === 0 ? (
                <tr><td colSpan={6} className="cwui-auth-empty">{label('No cluster members configured.', '尚未配置集群成员。')}</td></tr>
              ) : entriesAt(tree, ['cluster', 'cluster-members']).map((entry, index) => (
                <tr key={`cluster-${index}`}>
                  <td><input className="cwui-input" value={entryName(entry, `device-${index}`)} aria-label={label('Cluster Device ID', '集群设备 ID')} onChange={(event) => update((draft) => { const list = entriesAt(draft, ['cluster', 'cluster-members']); setEntryName(list[index], event.target.value); setEntries(draft, ['cluster', 'cluster-members'], list) })} /></td>
                  <td><input className="cwui-input" value={readText(entry, ['ha4-ip-address'])} aria-label={label('HA4 IPv4/IPv6 Address', 'HA4 IPv4/IPv6 地址')} onChange={(event) => update((draft) => { const list = entriesAt(draft, ['cluster', 'cluster-members']); setText(list[index], ['ha4-ip-address'], event.target.value); setEntries(draft, ['cluster', 'cluster-members'], list) })} /></td>
                  <td><input className="cwui-input" value={readText(entry, ['ha4-backup-ip-address'])} aria-label={label('HA4-Backup IPv4/IPv6 Address', 'HA4 备份 IPv4/IPv6 地址')} onChange={(event) => update((draft) => { const list = entriesAt(draft, ['cluster', 'cluster-members']); setText(list[index], ['ha4-backup-ip-address'], event.target.value); setEntries(draft, ['cluster', 'cluster-members'], list) })} /></td>
                  <td><input type="checkbox" checked={readText(entry, ['session-synchronization']) !== 'disabled'} aria-label={label('Session Synchronization', '会话同步')} onChange={(event) => update((draft) => { const list = entriesAt(draft, ['cluster', 'cluster-members']); setText(list[index], ['session-synchronization'], event.target.checked ? 'enabled' : 'disabled'); setEntries(draft, ['cluster', 'cluster-members'], list) })} /></td>
                  <td><input className="cwui-input" value={readText(entry, ['comments'])} aria-label={label('Description', '描述')} onChange={(event) => update((draft) => { const list = entriesAt(draft, ['cluster', 'cluster-members']); setText(list[index], ['comments'], event.target.value); setEntries(draft, ['cluster', 'cluster-members'], list) })} /></td>
                  <td><button type="button" className="cwui-btn" onClick={() => update((draft) => setEntries(draft, ['cluster', 'cluster-members'], entriesAt(draft, ['cluster', 'cluster-members']).filter((_, itemIndex) => itemIndex !== index)))}>{label('Delete', '删除')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="cwui-table-actions">
          <button type="button" className="cwui-btn" onClick={() => update((draft) => { const list = entriesAt(draft, ['cluster', 'cluster-members']); const item = makeEntry('device', list.map((entry) => entryName(entry, ''))); setText(item, ['session-synchronization'], 'enabled'); setEntries(draft, ['cluster', 'cluster-members'], [...list, item]) })}>{label('Add', '添加')}</button>
        </div>
        <div className="cwui-form-note">{label('Cluster IDs, HA4 addresses and session synchronization are written to cluster/cluster-members. Other fields are preserved.', '集群 ID、HA4 地址和会话同步写入 cluster/cluster-members，其他字段会原样保留。')}</div>
      </AdminCard>
    </div>
  )

  const activeContent = active === 'general' ? generalContent : active === 'communications' ? communicationsContent : active === 'monitoring' ? monitoringContent : clusterContent

  return (
    <div className="cwui-page cwui-device-admin-page cwui-ha-page">
      <CwPageTabs
        items={TABS.map((tab) => ({ key: tab.key, label: isEnglish ? tab.en : tab.zh }))}
        active={active}
        onChange={(key) => setActive(key as HaTabKey)}
      />
      {loading ? <div className="cwui-admin-schema"><div className="cwui-banner">{isEnglish ? 'Loading high availability settings…' : '正在加载高可用性设置…'}</div></div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load high availability settings: ' : '高可用性设置读取失败：'}{error}</div> : null}
      {!loading && !error ? <div className="cwui-ha-content">{activeContent}</div> : null}
      <CwActionBar actions={[
        { key: 'save', label: isEnglish ? 'Save' : '保存', disabled: saving || offline || (!dirty && !sshDirty), onClick: () => void save() },
        { key: 'reload', label: isEnglish ? 'Reload' : '重新加载', disabled: loading || saving, onClick: () => setReloadKey((value) => value + 1) }
      ]} />
    </div>
  )
}
