import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import { applyChoiceSelection, buildXPath, cloneElement, emptyElement, emptyRootForSteps, findElementAtPath, isMissingNodeError, parseConfigResponse, removeElementsAtPath, serializeElement, setElementTextAtPath } from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { schemaPathToSteps } from '../lib/webuiConfig'
import { CwActionBar, CwFormRow, CwPageTabs } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDeviceAdmin.css'

type UserIdTabKey = 'mapping' | 'connection' | 'ts' | 'group' | 'trusted' | 'portal' | 'cloud'
const TABS: Array<{ key: UserIdTabKey; en: string; zh: string; schema: string; card?: string }> = [
  { key: 'mapping', en: 'User Mapping', zh: '用户映射', schema: 'devices.entry.vsys.entry.user-id-collector' },
  { key: 'connection', en: 'Connection Security', zh: '连接安全', schema: 'devices.entry.vsys.entry.user-id-ssl-auth', card: 'User-ID Connection Security' },
  { key: 'ts', en: 'Terminal Server Agents', zh: '终端服务器代理', schema: 'devices.entry.vsys.entry.ts-agent' },
  { key: 'group', en: 'Group Mapping Settings', zh: '组映射设置', schema: 'devices.entry.vsys.entry.group-mapping' },
  { key: 'trusted', en: 'Trusted Source Address', zh: '受信任源地址', schema: 'devices.entry.vsys.entry.x-authenticated-user', card: 'Trusted Source Address' },
  { key: 'portal', en: 'Authentication Portal Settings', zh: '认证门户设置', schema: 'devices.entry.vsys.entry.captive-portal', card: 'Authentication Portal' },
  { key: 'cloud', en: 'Cloud Identity Engine', zh: '云身份引擎', schema: 'devices.entry.vsys.entry.cloud-identity-engine' }
]

function readText(root: XmlElement | null, path: string[]): string {
  return findElementAtPath(root ?? emptyRootForSteps([]), path)?.text?.trim() ?? ''
}
function readBool(root: XmlElement | null, path: string[], fallback = false): boolean {
  const value = readText(root, path)
  return value ? value === 'yes' : fallback
}
function setText(root: XmlElement, path: string[], value: string): void {
  if (value.trim()) setElementTextAtPath(root, path, value.trim())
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
function arrayEntryName(entry: XmlElement, fallback: string): string {
  return entry.attributes.name || fallback
}
function setEntryName(entry: XmlElement, value: string): void {
  entry.attributes.name = value.trim()
}
function renameUnique(base: string, existing: string[]): string {
  let index = 1
  let name = `${base}-${index}`
  while (existing.includes(name)) { index += 1; name = `${base}-${index}` }
  return name
}
function makeEntry(kind: string, existing: string[]): XmlElement {
  return emptyElement('entry', { name: renameUnique(kind, existing) })
}

function AdminCard({ title, children }: { title: string; children: React.ReactNode }): JSX.Element {
  return (
    <section className="cwui-admin-card">
      <header className="cwui-admin-card-title">{title}</header>
      <div className="cwui-admin-card-body">{children}</div>
    </section>
  )
}

export function ClassicUserIdentificationPage(): JSX.Element {
  const { language, session, offline, notify } = useApp()
  const isEnglish = language === 'en'
  const [active, setActive] = useState<UserIdTabKey>('mapping')
  const [trees, setTrees] = useState<Record<string, XmlElement | null>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [dirty, setDirty] = useState<Set<UserIdTabKey>>(new Set())
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const activeTab = TABS.find((tab) => tab.key === active) ?? TABS[0]
  const stepsByTab = useMemo(() => Object.fromEntries(TABS.map((tab) => [tab.key, schemaPathToSteps(tab.schema, vsys)])), [vsys])
  const label = (en: string, zh: string): string => (isEnglish ? en : zh)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const results = await Promise.all(TABS.map(async (tab) => {
          const steps = stepsByTab[tab.key]
          if (!steps) return [tab.key, null] as const
          try {
            const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: buildXPath(steps) }))
            return [tab.key, parseConfigResponse(result.raw, steps) ?? emptyRootForSteps(steps)] as const
          } catch (failure) {
            if (isMissingNodeError(failure)) return [tab.key, emptyRootForSteps(steps)] as const
            throw failure
          }
        }))
        if (cancelled) return
        setTrees(Object.fromEntries(results))
        setDirty(new Set())
      } catch (loadError) {
        if (!cancelled) setError(messageOf(loadError))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [stepsByTab, reloadKey])

  const tree = trees[active] ?? null
  const update = (tab: UserIdTabKey, mutator: (draft: XmlElement) => void): void => {
    setTrees((current) => {
      const source = current[tab]
      if (!source) return current
      const draft = cloneElement(source)
      mutator(draft)
      return { ...current, [tab]: draft }
    })
    setDirty((current) => new Set([...current, tab]))
  }
  const save = async (): Promise<void> => {
    if (saving || offline) return
    if (dirty.size === 0) { notify(isEnglish ? 'No changes to save.' : '没有需要保存的修改。', 'info'); return }
    setSaving(true)
    try {
      for (const tabKey of dirty) {
        const target = trees[tabKey]
        const steps = stepsByTab[tabKey]
        if (!target || !steps) continue
        await unwrap(window.pa.executeRawApi({ action: 'edit', xpath: buildXPath(steps), element: serializeElement(target) }))
      }
      notify(isEnglish ? 'User identification settings saved to candidate configuration (not committed).' : '用户标识设置已写入候选配置（尚未提交）。', 'success')
      setDirty(new Set())
      setReloadKey((value) => value + 1)
    } catch (saveError) {
      notify(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`, 'error')
    } finally { setSaving(false) }
  }

  const field = (path: string[], labelText: string, tab: UserIdTabKey = active, type: 'text' | 'number' = 'text', defaultValue = ''): JSX.Element => (
    <CwFormRow label={labelText}>
      <input
        className="cwui-input"
        value={readText(trees[tab] ?? null, path) || defaultValue}
        inputMode={type === 'number' ? 'numeric' : undefined}
        spellCheck={false}
        onChange={(event) => update(tab, (draft) => setText(draft, path, type === 'number' ? event.target.value.replace(/[^\d]/g, '') : event.target.value))}
      />
    </CwFormRow>
  )
  const portalMode = tree && findElementAtPath(tree, ['mode'])?.children[0]?.tag === 'redirect' ? 'redirect' : 'transparent'
  const check = (path: string[], labelText: string, tab: UserIdTabKey = active, defaultValue = false): JSX.Element => (
    <CwFormRow label={labelText}>
      <label className="cwui-check">
        <input type="checkbox" checked={readBool(trees[tab] ?? null, path, defaultValue)} onChange={(event) => update(tab, (draft) => setBool(draft, path, event.target.checked))} />
        <span>{labelText}</span>
      </label>
    </CwFormRow>
  )

  const inputCell = (value: string, onChange: (value: string) => void, ariaLabel: string, type: 'text' | 'number' = 'text'): JSX.Element => (
    <td><input className="cwui-input" value={value} type={type} inputMode={type === 'number' ? 'numeric' : undefined} spellCheck={false} aria-label={ariaLabel} onChange={(event) => onChange(type === 'number' ? event.target.value.replace(/[^\d]/g, '') : event.target.value)} /></td>
  )

  const table = (left: React.ReactNode, actions?: React.ReactNode): JSX.Element => (
    <div className="cwui-userid-table">
      <div className="cwui-auth-grid-wrap">{left}</div>
      {actions ? <div className="cwui-userid-table-actions">{actions}</div> : null}
    </div>
  )

  const mapping = tree ? (
    <div className="cwui-admin-cards cwui-userid-cards">
      <AdminCard title={label('Palo Alto Networks User-ID Agent Setup', 'Palo Alto Networks User-ID 代理设置')}>
        {field(['setting', 'domain-name'], label('Domain\'s DNS Name', '域的 DNS 名称'))}
        {field(['setting', 'server-profile'], label('Kerberos Server Profile', 'Kerberos 服务器配置文件'))}
        {check(['setting', 'enable-security-log'], label('Enable Security Log', '启用安全日志'), 'mapping', true)}
        {field(['setting', 'security-log-interval'], label('Server Log Monitor Frequency (sec)', '服务器日志监控频率（秒）'), 'mapping', 'number', '2')}
        {check(['setting', 'enable-session'], label('Enable Session', '启用会话'))}
        {field(['setting', 'session-interval'], label('Server Session Read Frequency (sec)', '服务器会话读取频率（秒）'), 'mapping', 'number', '10')}
        {field(['setting', 'edirectory-query-interval'], label('Novell eDirectory Query Interval (sec)', 'Novell eDirectory 查询间隔（秒）'), 'mapping', 'number', '30')}
        {field(['setting', 'syslog-service-profile'], label('Syslog Service Profile', 'Syslog 服务配置文件'))}
        {check(['setting', 'enable-probing'], label('Enable Probing', '启用探测'))}
        {field(['setting', 'client-probing-interval'], label('Probe Interval (min)', '探测间隔（分钟）'), 'mapping', 'number', '20')}
        {check(['setting', 'enable-mapping-timeout'], label('Enable User Identification Timeout', '启用用户标识超时'), 'mapping', true)}
        {field(['setting', 'ip-user-mapping-timeout'], label('User Identification Timeout (min)', '用户标识超时（分钟）'), 'mapping', 'number', '45')}
        {check(['setting', 'enable-user-match'], label('Allow matching usernames without domains', '允许匹配不带域的用户名'))}
        <div className="cwui-form-note">{isEnglish ? 'WMI account/password, syslog parse profiles and other hidden fields are preserved unchanged.' : 'WMI 账号/密码、Syslog 解析配置等未显示字段会原样保留。'}</div>
      </AdminCard>
      <AdminCard title={label('Server Monitoring', '服务器监控')}>
        {table(
          <table className="cwui-auth-grid cwui-userid-grid">
            <thead><tr><th>{label('Name', '名称')}</th><th>{label('Enabled', '启用')}</th><th>{label('Type', '类型')}</th><th>{label('Network Address', '网络地址')}</th><th>{label('Status', '状态')}</th><th /></tr></thead>
            <tbody>
              {entriesAt(tree, ['server-monitor']).length === 0 ? <tr><td colSpan={6} className="cwui-auth-empty">{label('No monitored servers.', '尚未配置监控服务器。')}</td></tr> : entriesAt(tree, ['server-monitor']).map((entry, index) => {
                const choice = entry.children.find((child) => child.tag === 'choice')
                const branch = choice?.children[0]
                const type = branch?.tag ?? 'active-directory'
                const target = branch?.children.find((child) => child.tag === 'host' || child.tag === 'server-profile' || child.tag === 'address')?.tag ?? (type === 'e-directory' ? 'server-profile' : type === 'syslog' ? 'address' : 'host')
                return (
                  <tr key={`server-${index}`}>
                    {inputCell(arrayEntryName(entry, `server-${index}`), (value) => update('mapping', (draft) => { const list = entriesAt(draft, ['server-monitor']); setEntryName(list[index], value); setEntries(draft, ['server-monitor'], list) }), label('Name', '名称'))}
                    <td><input type="checkbox" checked={!readBool(entry, ['disabled'])} aria-label={label('Enabled', '启用')} onChange={(event) => update('mapping', (draft) => { const list = entriesAt(draft, ['server-monitor']); setBool(list[index], ['disabled'], !event.target.checked); setEntries(draft, ['server-monitor'], list) })} /></td>
                    <td>{type}</td>
                    {inputCell(readText(entry, ['choice', type, target]), (value) => update('mapping', (draft) => { const list = entriesAt(draft, ['server-monitor']); const item = list[index]; const choiceItem = item.children.find((child) => child.tag === 'choice') ?? emptyElement('choice'); const branchItem = choiceItem.children.find((child) => child.tag === type) ?? emptyElement(type); if (!branchItem.children.some((child) => child.tag === target)) branchItem.children.push(emptyElement(target)); setText(branchItem, [target], value); setEntries(draft, ['server-monitor'], list) }), label('Network Address', '网络地址'))}
                    <td>—</td>
                    <td><button type="button" className="cwui-btn" onClick={() => update('mapping', (draft) => setEntries(draft, ['server-monitor'], entriesAt(draft, ['server-monitor']).filter((_, itemIndex) => itemIndex !== index)))}>{label('Delete', '删除')}</button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>,
          <button type="button" className="cwui-btn" onClick={() => update('mapping', (draft) => { const list = entriesAt(draft, ['server-monitor']); const item = makeEntry('server', list.map((entry) => arrayEntryName(entry, ''))); const choice = emptyElement('choice'); const branch = emptyElement('active-directory'); branch.children.push(emptyElement('type')); branch.children.push(emptyElement('host')); choice.children.push(branch); item.children.push(choice); setEntries(draft, ['server-monitor'], [...list, item]) })}>{label('Add', '添加')}</button>
        )}
      </AdminCard>
      <AdminCard title={label('Include/Exclude Networks', '包含/排除网络')}>
        {table(
          <table className="cwui-auth-grid cwui-userid-grid">
            <thead><tr><th>{label('Name', '名称')}</th><th>{label('Enabled', '启用')}</th><th>{label('Type', '类型')}</th><th>{label('Network Address', '网络地址')}</th><th /></tr></thead>
            <tbody>
              {entriesAt(tree, ['include-exclude-network']).length === 0 ? <tr><td colSpan={5} className="cwui-auth-empty">{label('No include/exclude networks.', '尚未配置包含/排除网络。')}</td></tr> : entriesAt(tree, ['include-exclude-network']).map((entry, index) => (
                <tr key={`network-${index}`}>
                  {inputCell(arrayEntryName(entry, `network-${index}`), (value) => update('mapping', (draft) => { const list = entriesAt(draft, ['include-exclude-network']); setEntryName(list[index], value); setEntries(draft, ['include-exclude-network'], list) }), label('Name', '名称'))}
                  <td><input type="checkbox" checked={!readBool(entry, ['disabled'])} aria-label={label('Enabled', '启用')} onChange={(event) => update('mapping', (draft) => { const list = entriesAt(draft, ['include-exclude-network']); setBool(list[index], ['disabled'], !event.target.checked); setEntries(draft, ['include-exclude-network'], list) })} /></td>
                  <td><select className="cwui-select" value={readText(entry, ['discovery']) || 'include'} onChange={(event) => update('mapping', (draft) => { const list = entriesAt(draft, ['include-exclude-network']); setText(list[index], ['discovery'], event.target.value); setEntries(draft, ['include-exclude-network'], list) })}><option value="include">{label('Include', '包含')}</option><option value="exclude">{label('Exclude', '排除')}</option></select></td>
                  {inputCell(readText(entry, ['network-address']), (value) => update('mapping', (draft) => { const list = entriesAt(draft, ['include-exclude-network']); setText(list[index], ['network-address'], value); setEntries(draft, ['include-exclude-network'], list) }), label('Network Address', '网络地址'))}
                  <td><button type="button" className="cwui-btn" onClick={() => update('mapping', (draft) => setEntries(draft, ['include-exclude-network'], entriesAt(draft, ['include-exclude-network']).filter((_, itemIndex) => itemIndex !== index)))}>{label('Delete', '删除')}</button></td>
                </tr>
              ))}
            </tbody>
          </table>,
          <button type="button" className="cwui-btn" onClick={() => update('mapping', (draft) => { const list = entriesAt(draft, ['include-exclude-network']); const item = makeEntry('network', list.map((entry) => arrayEntryName(entry, ''))); setText(item, ['discovery'], 'include'); setEntries(draft, ['include-exclude-network'], [...list, item]) })}>{label('Add', '添加')}</button>
        )}
        <div className="cwui-form-note">{label('Existing custom include/exclude network sequences and other hidden fields are preserved.', '现有自定义包含/排除网络序列等未显示字段会原样保留。')}</div>
      </AdminCard>
    </div>
  ) : null

  const simpleTab = (): JSX.Element | null => {
    if (!tree) return null
    if (active === 'connection') {
      return <div className="cwui-admin-cards cwui-userid-cards"><AdminCard title={label('User-ID Connection Security', 'User-ID 连接安全')}>{field(['certificate-profile'], label('User-ID Certificate Profile', 'User-ID 证书配置文件'))}</AdminCard></div>
    }
    if (active === 'trusted') {
      return <div className="cwui-admin-cards cwui-userid-cards"><AdminCard title={label('Trusted Source Address', '受信任源地址')}>{check(['enabled'], label('Enabled', '启用'))}<div className="cwui-form-note">{label('The hidden Overwrite XAU setting is preserved unchanged.', '隐藏的“覆盖 XAU”设置会原样保留。')}</div></AdminCard></div>
    }
    if (active === 'portal') {
      return (
        <div className="cwui-admin-cards cwui-userid-cards">
          <AdminCard title={label('Authentication Portal', '认证门户')}>
            {check(['enable-captive-portal'], label('Enable Authentication Portal', '启用认证门户'), 'portal', true)}
            {field(['timer'], label('Timer (min)', '计时器（分钟）'), 'portal', 'number', '60')}
            {field(['idle-timer'], label('Idle Timer (min)', '空闲计时器（分钟）'), 'portal', 'number', '15')}
            {field(['ssl-tls-service-profile'], label('SSL/TLS Service Profile', 'SSL/TLS 服务配置文件'))}
            {field(['authentication-profile'], label('Authentication Profile', '身份验证配置文件'))}
            {field(['gp-udp-port'], label('Network Port for Inbound Authentication Prompts (UDP)', '入站认证提示网络端口（UDP）'), 'portal', 'number', '4501')}
            {field(['certificate-profile'], label('Certificate Profile', '证书配置文件'))}
            <CwFormRow label={label('Mode', '模式')}>
              <select id="cw-userid-portal-mode" className="cwui-select" value={portalMode} onChange={(event) => update('portal', (draft) => applyChoiceSelection(draft, ['mode'], ['transparent', 'redirect'], event.target.value))}>
                <option value="transparent">{label('transparent', '透明')}</option>
                <option value="redirect">{label('redirect', '重定向')}</option>
              </select>
            </CwFormRow>
            {portalMode === 'redirect' ? (
              <fieldset className="cwui-fieldset">
                <legend>{label('Redirect Settings', '重定向设置')}</legend>
                {field(['redirect-host'], label('Redirect Host', '重定向主机'))}
                {field(['redirect-host-v6'], label('Redirect Host IPv6', '重定向主机 IPv6'))}
                {check(['mode', 'redirect', 'session-cookie', 'enable'], label('Enable Session Cookie', '启用会话 Cookie'), 'portal', true)}
                {field(['mode', 'redirect', 'session-cookie', 'timeout'], label('Session Cookie Timeout (min)', '会话 Cookie 超时（分钟）'), 'portal', 'number', '1440')}
                {check(['mode', 'redirect', 'session-cookie', 'roaming'], label('Enable IP Roaming', '启用 IP 漫游'), 'portal', true)}
              </fieldset>
            ) : null}
            <div className="cwui-form-note">{label('Redirect and session-cookie settings are preserved when Mode is transparent.', '模式为透明时，重定向和会话 Cookie 设置会原样保留。')}</div>
          </AdminCard>
        </div>
      )
    }
    if (active === 'ts') {
      return (
        <div className="cwui-admin-cards cwui-userid-cards">
          <AdminCard title={label('Terminal Server Agents', '终端服务器代理')}>
            {table(
              <table className="cwui-auth-grid cwui-userid-grid">
                <thead><tr><th>{label('Name', '名称')}</th><th>{label('Enabled', '启用')}</th><th>{label('Host', '主机')}</th><th>{label('Port', '端口')}</th><th>{label('Connected', '已连接')}</th><th /></tr></thead>
                <tbody>
                  {entriesAt(tree, []).length === 0 ? <tr><td colSpan={6} className="cwui-auth-empty">{label('No terminal server agents.', '尚未配置终端服务器代理。')}</td></tr> : entriesAt(tree, []).map((entry, index) => (
                    <tr key={`ts-${index}`}>
                      {inputCell(arrayEntryName(entry, `agent-${index}`), (value) => update('ts', (draft) => { const list = entriesAt(draft, []); setEntryName(list[index], value); setEntries(draft, [], list) }), label('Name', '名称'))}
                      <td><input type="checkbox" checked={!readBool(entry, ['disabled'])} aria-label={label('Enabled', '启用')} onChange={(event) => update('ts', (draft) => { const list = entriesAt(draft, []); setBool(list[index], ['disabled'], !event.target.checked); setEntries(draft, [], list) })} /></td>
                      {inputCell(readText(entry, ['host']), (value) => update('ts', (draft) => { const list = entriesAt(draft, []); setText(list[index], ['host'], value); setEntries(draft, [], list) }), label('Host', '主机'))}
                      {inputCell(readText(entry, ['port']) || '5009', (value) => update('ts', (draft) => { const list = entriesAt(draft, []); setText(list[index], ['port'], value); setEntries(draft, [], list) }), label('Port', '端口'), 'number')}
                      <td>—</td>
                      <td><button type="button" className="cwui-btn" onClick={() => update('ts', (draft) => setEntries(draft, [], entriesAt(draft, []).filter((_, itemIndex) => itemIndex !== index)))}>{label('Delete', '删除')}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>,
              <button type="button" className="cwui-btn" onClick={() => update('ts', (draft) => { const list = entriesAt(draft, []); const item = makeEntry('agent', list.map((entry) => arrayEntryName(entry, ''))); setText(item, ['port'], '5009'); setEntries(draft, [], [...list, item]) })}>{label('Add', '添加')}</button>
            )}
          </AdminCard>
        </div>
      )
    }
    if (active === 'group') {
      return (
        <div className="cwui-admin-cards cwui-userid-cards">
          <AdminCard title={label('Group Mapping Settings', '组映射设置')}>
            {table(
              <table className="cwui-auth-grid cwui-userid-grid">
                <thead><tr><th>{label('Name', '名称')}</th><th>{label('Enabled', '启用')}</th><th>{label('Server Profile', '服务器配置文件')}</th><th>{label('Update Interval (sec)', '更新间隔（秒）')}</th><th /></tr></thead>
                <tbody>
                  {entriesAt(tree, []).length === 0 ? <tr><td colSpan={5} className="cwui-auth-empty">{label('No group mapping settings.', '尚未配置组映射设置。')}</td></tr> : entriesAt(tree, []).map((entry, index) => (
                    <tr key={`group-${index}`}>
                      {inputCell(arrayEntryName(entry, `group-${index}`), (value) => update('group', (draft) => { const list = entriesAt(draft, []); setEntryName(list[index], value); setEntries(draft, [], list) }), label('Name', '名称'))}
                      <td><input type="checkbox" checked={!readBool(entry, ['disabled'])} aria-label={label('Enabled', '启用')} onChange={(event) => update('group', (draft) => { const list = entriesAt(draft, []); setBool(list[index], ['disabled'], !event.target.checked); setEntries(draft, [], list) })} /></td>
                      {inputCell(readText(entry, ['server-profile']), (value) => update('group', (draft) => { const list = entriesAt(draft, []); setText(list[index], ['server-profile'], value); setEntries(draft, [], list) }), label('Server Profile', '服务器配置文件'))}
                      {inputCell(readText(entry, ['update-interval']) || '3600', (value) => update('group', (draft) => { const list = entriesAt(draft, []); setText(list[index], ['update-interval'], value); setEntries(draft, [], list) }), label('Update Interval', '更新间隔'), 'number')}
                      <td><button type="button" className="cwui-btn" onClick={() => update('group', (draft) => setEntries(draft, [], entriesAt(draft, []).filter((_, itemIndex) => itemIndex !== index)))}>{label('Delete', '删除')}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>,
              <button type="button" className="cwui-btn" onClick={() => update('group', (draft) => { const list = entriesAt(draft, []); const item = makeEntry('group', list.map((entry) => arrayEntryName(entry, ''))); setText(item, ['update-interval'], '3600'); setEntries(draft, [], [...list, item]) })}>{label('Add', '添加')}</button>
            )}
            <div className="cwui-form-note">{label('LDAP filters, attributes and custom group mappings not shown here are preserved unchanged.', '未显示的 LDAP 过滤器、属性及自定义组映射会原样保留。')}</div>
          </AdminCard>
        </div>
      )
    }
    if (active === 'cloud') {
      return (
        <div className="cwui-admin-cards cwui-userid-cards">
          <AdminCard title={label('Cloud Identity Engine', '云身份引擎')}>
            {table(
              <table className="cwui-auth-grid cwui-userid-grid">
                <thead><tr><th>{label('Name', '名称')}</th><th>{label('Region', '区域')}</th><th>{label('Instance', '实例')}</th><th>{label('Domain', '域')}</th><th>{label('Update Interval (min)', '更新间隔（分钟）')}</th><th>{label('Enabled', '启用')}</th><th /></tr></thead>
                <tbody>
                  {entriesAt(tree, []).length === 0 ? <tr><td colSpan={7} className="cwui-auth-empty">{label('No cloud identity engine instances.', '尚未配置云身份引擎实例。')}</td></tr> : entriesAt(tree, []).map((entry, index) => (
                    <tr key={`cloud-${index}`}>
                      {inputCell(arrayEntryName(entry, `cloud-${index}`), (value) => update('cloud', (draft) => { const list = entriesAt(draft, []); setEntryName(list[index], value); setEntries(draft, [], list) }), label('Name', '名称'))}
                      {inputCell(readText(entry, ['region']), (value) => update('cloud', (draft) => { const list = entriesAt(draft, []); setText(list[index], ['region'], value); setEntries(draft, [], list) }), label('Region', '区域'))}
                      {inputCell(readText(entry, ['cloud-identity-engine-instance']), (value) => update('cloud', (draft) => { const list = entriesAt(draft, []); setText(list[index], ['cloud-identity-engine-instance'], value); setEntries(draft, [], list) }), label('Instance', '实例'))}
                      {inputCell(readText(entry, ['domain']), (value) => update('cloud', (draft) => { const list = entriesAt(draft, []); setText(list[index], ['domain'], value); setEntries(draft, [], list) }), label('Domain', '域'))}
                      {inputCell(readText(entry, ['update-interval']) || '60', (value) => update('cloud', (draft) => { const list = entriesAt(draft, []); setText(list[index], ['update-interval'], value); setEntries(draft, [], list) }), label('Update Interval', '更新间隔'), 'number')}
                      <td><input type="checkbox" checked={readBool(entry, ['enabled'], true)} aria-label={label('Enabled', '启用')} onChange={(event) => update('cloud', (draft) => { const list = entriesAt(draft, []); setBool(list[index], ['enabled'], event.target.checked); setEntries(draft, [], list) })} /></td>
                      <td><button type="button" className="cwui-btn" onClick={() => update('cloud', (draft) => setEntries(draft, [], entriesAt(draft, []).filter((_, itemIndex) => itemIndex !== index)))}>{label('Delete', '删除')}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>,
              <button type="button" className="cwui-btn" onClick={() => update('cloud', (draft) => { const list = entriesAt(draft, []); const item = makeEntry('cloud', list.map((entry) => arrayEntryName(entry, ''))); setBool(item, ['enabled'], true); setEntries(draft, [], [...list, item]) })}>{label('Add', '添加')}</button>
            )}
          </AdminCard>
        </div>
      )
    }
    return null
  }

  if (!stepsByTab[active]) {
    return <div className="cwui-page cwui-device-admin-page cwui-userid-page"><div className="cwui-banner cwui-banner-error">{label('Unable to map this User Identification scope.', '无法映射该用户标识配置作用域。')}</div></div>
  }

  return (
    <div className="cwui-page cwui-device-admin-page cwui-userid-page">
      <CwPageTabs
        items={TABS.map((tab) => ({ key: tab.key, label: isEnglish ? tab.en : tab.zh }))}
        active={active}
        onChange={(key) => setActive(key as UserIdTabKey)}
      />
      {loading ? <div className="cwui-banner">{label('Loading user identification settings…', '正在加载用户标识设置…')}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{label('Failed to load user identification settings: ', '用户标识设置读取失败：')}{error}</div> : null}
      {!loading && !error ? (active === 'mapping' ? mapping : simpleTab()) : null}
      <CwActionBar actions={[
        { key: 'save', label: label('Save', '保存'), disabled: saving || offline || dirty.size === 0, onClick: () => void save() },
        { key: 'reload', label: label('Reload', '重新加载'), disabled: loading || saving, onClick: () => setReloadKey((value) => value + 1) }
      ]} />
    </div>
  )
}
