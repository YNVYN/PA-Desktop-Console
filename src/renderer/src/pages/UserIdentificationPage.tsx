import type { JSX, ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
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
  Button,
  Checkbox,
  Field,
  Notice,
  PageHeader,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './UserIdentificationPage.css'

type UserIdTabKey = 'mapping' | 'connection' | 'ts' | 'group' | 'trusted' | 'portal' | 'cloud'

type UserIdTab = {
  key: UserIdTabKey
  en: string
  zh: string
  schema: string
  card?: string
}

const TABS: UserIdTab[] = [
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
  const trimmed = value.trim()
  if (trimmed) {
    setElementTextAtPath(root, path, trimmed)
    return
  }
  const existing = findElementAtPath(root, path)
  if (!existing) return
  if (existing.children.length === 0 && Object.keys(existing.attributes).length === 0) {
    removeElementsAtPath(root, path)
  } else {
    existing.text = ''
  }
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

function arrayEntryName(entry: XmlElement, fallback: string): string {
  return entry.attributes.name || fallback
}

function setEntryName(entry: XmlElement, value: string): void {
  entry.attributes.name = value.trim()
}

function renameUnique(base: string, existing: string[]): string {
  let index = 1
  let name = `${base}-${index}`
  while (existing.includes(name)) {
    index += 1
    name = `${base}-${index}`
  }
  return name
}

function makeEntry(kind: string, existing: string[]): XmlElement {
  return emptyElement('entry', { name: renameUnique(kind, existing) })
}

function monitorBranch(entry: XmlElement): XmlElement | null {
  const choice = entry.children.find((child) => child.tag === 'choice')
  return choice?.children[0] ?? null
}

function monitorType(entry: XmlElement): string {
  return monitorBranch(entry)?.tag ?? 'active-directory'
}

function monitorTarget(entry: XmlElement, type: string): string {
  const branch = monitorBranch(entry)
  return (
    branch?.children.find(
      (child) =>
        child.tag === 'host' || child.tag === 'server-profile' || child.tag === 'address'
    )?.tag ??
    (type === 'e-directory' ? 'server-profile' : type === 'syslog' ? 'address' : 'host')
  )
}

function setMonitorAddress(
  entry: XmlElement,
  type: string,
  target: string,
  value: string
): void {
  let choice = entry.children.find((child) => child.tag === 'choice')
  if (!choice) {
    choice = emptyElement('choice')
    entry.children.push(choice)
  }
  let branch = choice.children.find((child) => child.tag === type)
  if (!branch) {
    branch = emptyElement(type)
    choice.children.push(branch)
  }
  setText(branch, [target], value)
}

function makeServerEntry(existing: string[]): XmlElement {
  const item = makeEntry('server', existing)
  const choice = emptyElement('choice')
  const branch = emptyElement('active-directory')
  branch.children.push(emptyElement('type'))
  branch.children.push(emptyElement('host'))
  choice.children.push(branch)
  item.children.push(choice)
  return item
}

function AdminCard({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <section className="panel auth-userid-card">
      <div className="panel-toolbar auth-userid-card-head">
        <h3>{title}</h3>
      </div>
      <div className="auth-userid-card-body">{children}</div>
    </section>
  )
}

export function UserIdentificationPage(): JSX.Element {
  const { language, session, offline, notify } = useApp()
  const isEnglish = language === 'en'
  const [active, setActive] = useState<UserIdTabKey>('mapping')
  const [trees, setTrees] = useState<Record<string, XmlElement | null>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [dirty, setDirty] = useState<Set<UserIdTabKey>>(() => new Set())
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const stepsByTab = useMemo(
    () =>
      Object.fromEntries(
        TABS.map((tab) => [tab.key, schemaPathToSteps(tab.schema, vsys)] as const)
      ) as Record<UserIdTabKey, PathStep[] | null>,
    [vsys]
  )
  const label = (en: string, zh: string): string => (isEnglish ? en : zh)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const results = await Promise.all(
          TABS.map(async (tab) => {
            const steps = stepsByTab[tab.key]
            if (!steps) return [tab.key, null] as const
            try {
              const result = await unwrap(
                window.pa.executeRawApi({ action: 'get', xpath: buildXPath(steps) })
              )
              return [
                tab.key,
                parseConfigResponse(result.raw, steps) ?? emptyRootForSteps(steps)
              ] as const
            } catch (failure) {
              if (isMissingNodeError(failure)) {
                return [tab.key, emptyRootForSteps(steps)] as const
              }
              throw failure
            }
          })
        )
        if (cancelled) return
        setTrees(Object.fromEntries(results))
        setDirty(new Set())
      } catch (loadError) {
        if (!cancelled) setError(messageOf(loadError))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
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
    if (dirty.size === 0) {
      notify(isEnglish ? 'No changes to save.' : '没有需要保存的修改。', 'info')
      return
    }
    setSaving(true)
    try {
      for (const tabKey of dirty) {
        const target = trees[tabKey]
        const steps = stepsByTab[tabKey]
        if (!target || !steps) continue
        await unwrap(
          window.pa.executeRawApi({
            action: 'edit',
            xpath: buildXPath(steps),
            element: serializeElement(target)
          })
        )
      }
      notify(
        isEnglish
          ? 'User identification settings saved to candidate configuration (not committed).'
          : '用户标识设置已写入候选配置（尚未提交）。',
        'success'
      )
      setDirty(new Set())
      setReloadKey((value) => value + 1)
    } catch (saveError) {
      notify(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const field = (
    path: string[],
    labelText: string,
    tab: UserIdTabKey = active,
    type: 'text' | 'number' = 'text',
    defaultValue = ''
  ): JSX.Element => (
    <Field label={labelText}>
      <TextInput
        value={readText(trees[tab] ?? null, path) || defaultValue}
        inputMode={type === 'number' ? 'numeric' : undefined}
        spellCheck={false}
        onChange={(event) =>
          update(tab, (draft) =>
            setText(
              draft,
              path,
              type === 'number' ? event.target.value.replace(/[^\d]/g, '') : event.target.value
            )
          )
        }
      />
    </Field>
  )

  const check = (
    path: string[],
    labelText: string,
    tab: UserIdTabKey = active,
    defaultValue = false
  ): JSX.Element => (
    <Checkbox
      checked={readBool(trees[tab] ?? null, path, defaultValue)}
      label={labelText}
      onChange={(event) => update(tab, (draft) => setBool(draft, path, event.target.checked))}
    />
  )

  const inputCell = (
    value: string,
    onChange: (value: string) => void,
    ariaLabel: string,
    type: 'text' | 'number' = 'text'
  ): JSX.Element => (
    <td>
      <TextInput
        value={value}
        type={type}
        inputMode={type === 'number' ? 'numeric' : undefined}
        spellCheck={false}
        aria-label={ariaLabel}
        onChange={(event) =>
          onChange(
            type === 'number' ? event.target.value.replace(/[^\d]/g, '') : event.target.value
          )
        }
      />
    </td>
  )

  const mutateEntry = (
    tab: UserIdTabKey,
    path: string[],
    index: number,
    mutate: (entry: XmlElement) => void
  ): void => {
    update(tab, (draft) => {
      const list = entriesAt(draft, path)
      const item = list[index]
      if (!item) return
      mutate(item)
      setEntries(draft, path, list)
    })
  }

  const removeEntry = (tab: UserIdTabKey, path: string[], index: number): void => {
    update(tab, (draft) =>
      setEntries(
        draft,
        path,
        entriesAt(draft, path).filter((_, itemIndex) => itemIndex !== index)
      )
    )
  }

  const addEntry = (
    tab: UserIdTabKey,
    path: string[],
    make: (existing: string[]) => XmlElement
  ): void => {
    update(tab, (draft) => {
      const list = entriesAt(draft, path)
      const item = make(list.map((entry) => arrayEntryName(entry, '')))
      setEntries(draft, path, [...list, item])
    })
  }

  const renderMapping = (): JSX.Element | null => {
    if (!tree) return null
    const monitors = entriesAt(tree, ['server-monitor'])
    const networks = entriesAt(tree, ['include-exclude-network'])
    return (
      <div className="auth-userid-cards">
        <AdminCard
          title={label('Palo Alto Networks User-ID Agent Setup', 'Palo Alto Networks User-ID 代理设置')}
        >
          <div className="form-grid-2">
            {field(
              ['setting', 'domain-name'],
              label("Domain's DNS Name", '域的 DNS 名称'),
              'mapping'
            )}
            {field(
              ['setting', 'server-profile'],
              label('Kerberos Server Profile', 'Kerberos 服务器配置文件'),
              'mapping'
            )}
            {check(
              ['setting', 'enable-security-log'],
              label('Enable Security Log', '启用安全日志'),
              'mapping',
              true
            )}
            {field(
              ['setting', 'security-log-interval'],
              label('Server Log Monitor Frequency (sec)', '服务器日志监控频率（秒）'),
              'mapping',
              'number',
              '2'
            )}
            {check(['setting', 'enable-session'], label('Enable Session', '启用会话'), 'mapping')}
            {field(
              ['setting', 'session-interval'],
              label('Server Session Read Frequency (sec)', '服务器会话读取频率（秒）'),
              'mapping',
              'number',
              '10'
            )}
            {field(
              ['setting', 'edirectory-query-interval'],
              label('Novell eDirectory Query Interval (sec)', 'Novell eDirectory 查询间隔（秒）'),
              'mapping',
              'number',
              '30'
            )}
            {field(
              ['setting', 'syslog-service-profile'],
              label('Syslog Service Profile', 'Syslog 服务配置文件'),
              'mapping'
            )}
            {check(['setting', 'enable-probing'], label('Enable Probing', '启用探测'), 'mapping')}
            {field(
              ['setting', 'client-probing-interval'],
              label('Probe Interval (min)', '探测间隔（分钟）'),
              'mapping',
              'number',
              '20'
            )}
            {check(
              ['setting', 'enable-mapping-timeout'],
              label('Enable User Identification Timeout', '启用用户标识超时'),
              'mapping',
              true
            )}
            {field(
              ['setting', 'ip-user-mapping-timeout'],
              label('User Identification Timeout (min)', '用户标识超时（分钟）'),
              'mapping',
              'number',
              '45'
            )}
            {check(
              ['setting', 'enable-user-match'],
              label('Allow matching usernames without domains', '允许匹配不带域的用户名'),
              'mapping'
            )}
          </div>
          <div className="auth-userid-note">
            {isEnglish
              ? 'WMI account/password, syslog parse profiles and other hidden fields are preserved unchanged.'
              : 'WMI 账号/密码、Syslog 解析配置等未显示字段会原样保留。'}
          </div>
        </AdminCard>

        <AdminCard title={label('Server Monitoring', '服务器监控')}>
          <div className="auth-userid-table-block">
            <div className="table-wrap auth-userid-table-wrap">
              <table className="data-table auth-userid-table" style={{ minWidth: 640 }}>
                <colgroup>
                  <col style={{ width: 180 }} />
                  <col style={{ width: 70 }} />
                  <col style={{ width: 130 }} />
                  <col />
                  <col style={{ width: 70 }} />
                  <col style={{ width: 110 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>{label('Name', '名称')}</th>
                    <th className="auth-userid-check-cell">{label('Enabled', '启用')}</th>
                    <th>{label('Type', '类型')}</th>
                    <th>{label('Network Address', '网络地址')}</th>
                    <th>{label('Status', '状态')}</th>
                    <th className="auth-userid-col-actions" />
                  </tr>
                </thead>
                <tbody>
                  {monitors.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="auth-userid-empty">
                        {label('No monitored servers.', '尚未配置监控服务器。')}
                      </td>
                    </tr>
                  ) : (
                    monitors.map((entry, index) => {
                      const type = monitorType(entry)
                      const target = monitorTarget(entry, type)
                      return (
                        <tr key={`server-${index}`}>
                          {inputCell(
                            arrayEntryName(entry, `server-${index}`),
                            (value) =>
                              mutateEntry('mapping', ['server-monitor'], index, (item) =>
                                setEntryName(item, value)
                              ),
                            label('Name', '名称')
                          )}
                          <td className="auth-userid-check-cell">
                            <Checkbox
                              checked={!readBool(entry, ['disabled'])}
                              aria-label={label('Enabled', '启用')}
                              onChange={(event) =>
                                mutateEntry('mapping', ['server-monitor'], index, (item) =>
                                  setBool(item, ['disabled'], !event.target.checked)
                                )
                              }
                            />
                          </td>
                          <td>{type}</td>
                          {inputCell(
                            readText(entry, ['choice', type, target]),
                            (value) =>
                              mutateEntry('mapping', ['server-monitor'], index, (item) =>
                                setMonitorAddress(item, type, target, value)
                              ),
                            label('Network Address', '网络地址')
                          )}
                          <td>—</td>
                          <td className="auth-userid-col-actions">
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={<Trash2 size={14} />}
                              onClick={() => removeEntry('mapping', ['server-monitor'], index)}
                            >
                              {label('Delete', '删除')}
                            </Button>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div className="auth-userid-table-actions">
              <Button
                variant="secondary"
                size="sm"
                icon={<Plus size={14} />}
                onClick={() =>
                  addEntry('mapping', ['server-monitor'], (existing) => makeServerEntry(existing))
                }
              >
                {label('Add', '添加')}
              </Button>
            </div>
          </div>
        </AdminCard>

        <AdminCard title={label('Include/Exclude Networks', '包含/排除网络')}>
          <div className="auth-userid-table-block">
            <div className="table-wrap auth-userid-table-wrap">
              <table className="data-table auth-userid-table" style={{ minWidth: 560 }}>
                <colgroup>
                  <col style={{ width: 180 }} />
                  <col style={{ width: 70 }} />
                  <col style={{ width: 110 }} />
                  <col />
                  <col style={{ width: 110 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>{label('Name', '名称')}</th>
                    <th className="auth-userid-check-cell">{label('Enabled', '启用')}</th>
                    <th>{label('Type', '类型')}</th>
                    <th>{label('Network Address', '网络地址')}</th>
                    <th className="auth-userid-col-actions" />
                  </tr>
                </thead>
                <tbody>
                  {networks.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="auth-userid-empty">
                        {label('No include/exclude networks.', '尚未配置包含/排除网络。')}
                      </td>
                    </tr>
                  ) : (
                    networks.map((entry, index) => (
                      <tr key={`network-${index}`}>
                        {inputCell(
                          arrayEntryName(entry, `network-${index}`),
                          (value) =>
                            mutateEntry('mapping', ['include-exclude-network'], index, (item) =>
                              setEntryName(item, value)
                            ),
                          label('Name', '名称')
                        )}
                        <td className="auth-userid-check-cell">
                          <Checkbox
                            checked={!readBool(entry, ['disabled'])}
                            aria-label={label('Enabled', '启用')}
                            onChange={(event) =>
                              mutateEntry(
                                'mapping',
                                ['include-exclude-network'],
                                index,
                                (item) => setBool(item, ['disabled'], !event.target.checked)
                              )
                            }
                          />
                        </td>
                        <td>
                          <SelectInput
                            value={readText(entry, ['discovery']) || 'include'}
                            aria-label={label('Type', '类型')}
                            onChange={(event) =>
                              mutateEntry(
                                'mapping',
                                ['include-exclude-network'],
                                index,
                                (item) => setText(item, ['discovery'], event.target.value)
                              )
                            }
                          >
                            <option value="include">{label('Include', '包含')}</option>
                            <option value="exclude">{label('Exclude', '排除')}</option>
                          </SelectInput>
                        </td>
                        {inputCell(
                          readText(entry, ['network-address']),
                          (value) =>
                            mutateEntry(
                              'mapping',
                              ['include-exclude-network'],
                              index,
                              (item) => setText(item, ['network-address'], value)
                            ),
                          label('Network Address', '网络地址')
                        )}
                        <td className="auth-userid-col-actions">
                          <Button
                            variant="secondary"
                            size="sm"
                            icon={<Trash2 size={14} />}
                            onClick={() =>
                              removeEntry('mapping', ['include-exclude-network'], index)
                            }
                          >
                            {label('Delete', '删除')}
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="auth-userid-table-actions">
              <Button
                variant="secondary"
                size="sm"
                icon={<Plus size={14} />}
                onClick={() =>
                  addEntry('mapping', ['include-exclude-network'], (existing) => {
                    const item = makeEntry('network', existing)
                    setText(item, ['discovery'], 'include')
                    return item
                  })
                }
              >
                {label('Add', '添加')}
              </Button>
            </div>
          </div>
          <div className="auth-userid-note">
            {label(
              'Existing custom include/exclude network sequences and other hidden fields are preserved.',
              '现有自定义包含/排除网络序列等未显示字段会原样保留。'
            )}
          </div>
        </AdminCard>
      </div>
    )
  }

  const renderSimpleTab = (): JSX.Element | null => {
    if (!tree) return null
    if (active === 'connection') {
      return (
        <div className="auth-userid-cards">
          <AdminCard title={label('User-ID Connection Security', 'User-ID 连接安全')}>
            <div className="form-grid-2">
              {field(
                ['certificate-profile'],
                label('User-ID Certificate Profile', 'User-ID 证书配置文件'),
                'connection'
              )}
            </div>
          </AdminCard>
        </div>
      )
    }
    if (active === 'trusted') {
      return (
        <div className="auth-userid-cards">
          <AdminCard title={label('Trusted Source Address', '受信任源地址')}>
            {check(['enabled'], label('Enabled', '启用'), 'trusted')}
            <div className="auth-userid-note">
              {label(
                'The hidden Overwrite XAU setting is preserved unchanged.',
                '隐藏的“覆盖 XAU”设置会原样保留。'
              )}
            </div>
          </AdminCard>
        </div>
      )
    }
    if (active === 'portal') {
      const portalMode =
        findElementAtPath(tree, ['mode'])?.children[0]?.tag === 'redirect'
          ? 'redirect'
          : 'transparent'
      return (
        <div className="auth-userid-cards">
          <AdminCard title={label('Authentication Portal', '认证门户')}>
            <div className="form-grid-2">
              {check(
                ['enable-captive-portal'],
                label('Enable Authentication Portal', '启用认证门户'),
                'portal',
                true
              )}
              {field(['timer'], label('Timer (min)', '计时器（分钟）'), 'portal', 'number', '60')}
              {field(
                ['idle-timer'],
                label('Idle Timer (min)', '空闲计时器（分钟）'),
                'portal',
                'number',
                '15'
              )}
              {field(
                ['ssl-tls-service-profile'],
                label('SSL/TLS Service Profile', 'SSL/TLS 服务配置文件'),
                'portal'
              )}
              {field(
                ['authentication-profile'],
                label('Authentication Profile', '身份验证配置文件'),
                'portal'
              )}
              {field(
                ['gp-udp-port'],
                label(
                  'Network Port for Inbound Authentication Prompts (UDP)',
                  '入站认证提示网络端口（UDP）'
                ),
                'portal',
                'number',
                '4501'
              )}
              {field(
                ['certificate-profile'],
                label('Certificate Profile', '证书配置文件'),
                'portal'
              )}
              <Field label={label('Mode', '模式')}>
                <SelectInput
                  value={portalMode}
                  onChange={(event) =>
                    update('portal', (draft) =>
                      applyChoiceSelection(
                        draft,
                        ['mode'],
                        ['transparent', 'redirect'],
                        event.target.value
                      )
                    )
                  }
                >
                  <option value="transparent">{label('transparent', '透明')}</option>
                  <option value="redirect">{label('redirect', '重定向')}</option>
                </SelectInput>
              </Field>
            </div>
            {portalMode === 'redirect' ? (
              <fieldset className="auth-userid-fieldset">
                <legend>{label('Redirect Settings', '重定向设置')}</legend>
                <div className="form-grid-2">
                  {field(['redirect-host'], label('Redirect Host', '重定向主机'), 'portal')}
                  {field(
                    ['redirect-host-v6'],
                    label('Redirect Host IPv6', '重定向主机 IPv6'),
                    'portal'
                  )}
                  {check(
                    ['mode', 'redirect', 'session-cookie', 'enable'],
                    label('Enable Session Cookie', '启用会话 Cookie'),
                    'portal',
                    true
                  )}
                  {field(
                    ['mode', 'redirect', 'session-cookie', 'timeout'],
                    label('Session Cookie Timeout (min)', '会话 Cookie 超时（分钟）'),
                    'portal',
                    'number',
                    '1440'
                  )}
                  {check(
                    ['mode', 'redirect', 'session-cookie', 'roaming'],
                    label('Enable IP Roaming', '启用 IP 漫游'),
                    'portal',
                    true
                  )}
                </div>
              </fieldset>
            ) : null}
            <div className="auth-userid-note">
              {label(
                'Redirect and session-cookie settings are preserved when Mode is transparent.',
                '模式为透明时，重定向和会话 Cookie 设置会原样保留。'
              )}
            </div>
          </AdminCard>
        </div>
      )
    }
    if (active === 'ts') {
      const agents = entriesAt(tree, [])
      return (
        <div className="auth-userid-cards">
          <AdminCard title={label('Terminal Server Agents', '终端服务器代理')}>
            <div className="auth-userid-table-block">
              <div className="table-wrap auth-userid-table-wrap">
                <table className="data-table auth-userid-table" style={{ minWidth: 760 }}>
                  <colgroup>
                    <col style={{ width: 180 }} />
                    <col style={{ width: 70 }} />
                    <col style={{ width: 200 }} />
                    <col style={{ width: 90 }} />
                    <col style={{ width: 90 }} />
                    <col style={{ width: 110 }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>{label('Name', '名称')}</th>
                      <th className="auth-userid-check-cell">{label('Enabled', '启用')}</th>
                      <th>{label('Host', '主机')}</th>
                      <th>{label('Port', '端口')}</th>
                      <th>{label('Connected', '已连接')}</th>
                      <th className="auth-userid-col-actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {agents.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="auth-userid-empty">
                          {label('No terminal server agents.', '尚未配置终端服务器代理。')}
                        </td>
                      </tr>
                    ) : (
                      agents.map((entry, index) => (
                        <tr key={`ts-${index}`}>
                          {inputCell(
                            arrayEntryName(entry, `agent-${index}`),
                            (value) =>
                              mutateEntry('ts', [], index, (item) => setEntryName(item, value)),
                            label('Name', '名称')
                          )}
                          <td className="auth-userid-check-cell">
                            <Checkbox
                              checked={!readBool(entry, ['disabled'])}
                              aria-label={label('Enabled', '启用')}
                              onChange={(event) =>
                                mutateEntry('ts', [], index, (item) =>
                                  setBool(item, ['disabled'], !event.target.checked)
                                )
                              }
                            />
                          </td>
                          {inputCell(
                            readText(entry, ['host']),
                            (value) =>
                              mutateEntry('ts', [], index, (item) =>
                                setText(item, ['host'], value)
                              ),
                            label('Host', '主机')
                          )}
                          {inputCell(
                            readText(entry, ['port']) || '5009',
                            (value) =>
                              mutateEntry('ts', [], index, (item) =>
                                setText(item, ['port'], value)
                              ),
                            label('Port', '端口'),
                            'number'
                          )}
                          <td>—</td>
                          <td className="auth-userid-col-actions">
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={<Trash2 size={14} />}
                              onClick={() => removeEntry('ts', [], index)}
                            >
                              {label('Delete', '删除')}
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="auth-userid-table-actions">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Plus size={14} />}
                  onClick={() =>
                    addEntry('ts', [], (existing) => {
                      const item = makeEntry('agent', existing)
                      setText(item, ['port'], '5009')
                      return item
                    })
                  }
                >
                  {label('Add', '添加')}
                </Button>
              </div>
            </div>
          </AdminCard>
        </div>
      )
    }
    if (active === 'group') {
      const groups = entriesAt(tree, [])
      return (
        <div className="auth-userid-cards">
          <AdminCard title={label('Group Mapping Settings', '组映射设置')}>
            <div className="auth-userid-table-block">
              <div className="table-wrap auth-userid-table-wrap">
                <table className="data-table auth-userid-table" style={{ minWidth: 720 }}>
                  <colgroup>
                    <col style={{ width: 180 }} />
                    <col style={{ width: 70 }} />
                    <col style={{ width: 200 }} />
                    <col style={{ width: 120 }} />
                    <col style={{ width: 110 }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>{label('Name', '名称')}</th>
                      <th className="auth-userid-check-cell">{label('Enabled', '启用')}</th>
                      <th>{label('Server Profile', '服务器配置文件')}</th>
                      <th>{label('Update Interval (sec)', '更新间隔（秒）')}</th>
                      <th className="auth-userid-col-actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {groups.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="auth-userid-empty">
                          {label('No group mapping settings.', '尚未配置组映射设置。')}
                        </td>
                      </tr>
                    ) : (
                      groups.map((entry, index) => (
                        <tr key={`group-${index}`}>
                          {inputCell(
                            arrayEntryName(entry, `group-${index}`),
                            (value) =>
                              mutateEntry('group', [], index, (item) =>
                                setEntryName(item, value)
                              ),
                            label('Name', '名称')
                          )}
                          <td className="auth-userid-check-cell">
                            <Checkbox
                              checked={!readBool(entry, ['disabled'])}
                              aria-label={label('Enabled', '启用')}
                              onChange={(event) =>
                                mutateEntry('group', [], index, (item) =>
                                  setBool(item, ['disabled'], !event.target.checked)
                                )
                              }
                            />
                          </td>
                          {inputCell(
                            readText(entry, ['server-profile']),
                            (value) =>
                              mutateEntry('group', [], index, (item) =>
                                setText(item, ['server-profile'], value)
                              ),
                            label('Server Profile', '服务器配置文件')
                          )}
                          {inputCell(
                            readText(entry, ['update-interval']) || '3600',
                            (value) =>
                              mutateEntry('group', [], index, (item) =>
                                setText(item, ['update-interval'], value)
                              ),
                            label('Update Interval', '更新间隔'),
                            'number'
                          )}
                          <td className="auth-userid-col-actions">
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={<Trash2 size={14} />}
                              onClick={() => removeEntry('group', [], index)}
                            >
                              {label('Delete', '删除')}
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="auth-userid-table-actions">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Plus size={14} />}
                  onClick={() =>
                    addEntry('group', [], (existing) => {
                      const item = makeEntry('group', existing)
                      setText(item, ['update-interval'], '3600')
                      return item
                    })
                  }
                >
                  {label('Add', '添加')}
                </Button>
              </div>
            </div>
            <div className="auth-userid-note">
              {label(
                'LDAP filters, attributes and custom group mappings not shown here are preserved unchanged.',
                '未显示的 LDAP 过滤器、属性及自定义组映射会原样保留。'
              )}
            </div>
          </AdminCard>
        </div>
      )
    }
    if (active === 'cloud') {
      const instances = entriesAt(tree, [])
      return (
        <div className="auth-userid-cards">
          <AdminCard title={label('Cloud Identity Engine', '云身份引擎')}>
            <div className="auth-userid-table-block">
              <div className="table-wrap auth-userid-table-wrap">
                <table className="data-table auth-userid-table" style={{ minWidth: 980 }}>
                  <colgroup>
                    <col style={{ width: 160 }} />
                    <col style={{ width: 120 }} />
                    <col style={{ width: 180 }} />
                    <col style={{ width: 180 }} />
                    <col style={{ width: 110 }} />
                    <col style={{ width: 70 }} />
                    <col style={{ width: 110 }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>{label('Name', '名称')}</th>
                      <th>{label('Region', '区域')}</th>
                      <th>{label('Instance', '实例')}</th>
                      <th>{label('Domain', '域')}</th>
                      <th>{label('Update Interval (min)', '更新间隔（分钟）')}</th>
                      <th className="auth-userid-check-cell">{label('Enabled', '启用')}</th>
                      <th className="auth-userid-col-actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {instances.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="auth-userid-empty">
                          {label(
                            'No cloud identity engine instances.',
                            '尚未配置云身份引擎实例。'
                          )}
                        </td>
                      </tr>
                    ) : (
                      instances.map((entry, index) => (
                        <tr key={`cloud-${index}`}>
                          {inputCell(
                            arrayEntryName(entry, `cloud-${index}`),
                            (value) =>
                              mutateEntry('cloud', [], index, (item) =>
                                setEntryName(item, value)
                              ),
                            label('Name', '名称')
                          )}
                          {inputCell(
                            readText(entry, ['region']),
                            (value) =>
                              mutateEntry('cloud', [], index, (item) =>
                                setText(item, ['region'], value)
                              ),
                            label('Region', '区域')
                          )}
                          {inputCell(
                            readText(entry, ['cloud-identity-engine-instance']),
                            (value) =>
                              mutateEntry('cloud', [], index, (item) =>
                                setText(item, ['cloud-identity-engine-instance'], value)
                              ),
                            label('Instance', '实例')
                          )}
                          {inputCell(
                            readText(entry, ['domain']),
                            (value) =>
                              mutateEntry('cloud', [], index, (item) =>
                                setText(item, ['domain'], value)
                              ),
                            label('Domain', '域')
                          )}
                          {inputCell(
                            readText(entry, ['update-interval']) || '60',
                            (value) =>
                              mutateEntry('cloud', [], index, (item) =>
                                setText(item, ['update-interval'], value)
                              ),
                            label('Update Interval', '更新间隔'),
                            'number'
                          )}
                          <td className="auth-userid-check-cell">
                            <Checkbox
                              checked={readBool(entry, ['enabled'], true)}
                              aria-label={label('Enabled', '启用')}
                              onChange={(event) =>
                                mutateEntry('cloud', [], index, (item) =>
                                  setBool(item, ['enabled'], event.target.checked)
                                )
                              }
                            />
                          </td>
                          <td className="auth-userid-col-actions">
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={<Trash2 size={14} />}
                              onClick={() => removeEntry('cloud', [], index)}
                            >
                              {label('Delete', '删除')}
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="auth-userid-table-actions">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Plus size={14} />}
                  onClick={() =>
                    addEntry('cloud', [], (existing) => {
                      const item = makeEntry('cloud', existing)
                      setBool(item, ['enabled'], true)
                      return item
                    })
                  }
                >
                  {label('Add', '添加')}
                </Button>
              </div>
            </div>
          </AdminCard>
        </div>
      )
    }
    return null
  }

  const title = isEnglish ? 'User Identification' : '用户标识'
  const description = isEnglish
    ? 'Configure User-ID collectors, agents, group mapping, trusted sources and authentication portal settings.'
    : '配置 User-ID 采集器、代理、组映射、可信源地址与认证门户设置。'

  if (!stepsByTab[active]) {
    return (
      <div className="page auth-userid-page">
        <PageHeader
          eyebrow={isEnglish ? 'Device > User Identification' : '设备 > 用户标识'}
          title={title}
          description={description}
        />
        <Notice tone="danger">
          {label(
            'Unable to map this User Identification scope.',
            '无法映射该用户标识配置作用域。'
          )}
        </Notice>
      </div>
    )
  }

  return (
    <div className="page auth-userid-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > User Identification' : '设备 > 用户标识'}
        title={title}
        description={description}
        actions={
          <>
            <Button
              variant="secondary"
              icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
              onClick={() => setReloadKey((value) => value + 1)}
              disabled={loading || saving}
            >
              {label('Reload', '重新加载')}
            </Button>
            <Button
              variant="primary"
              icon={<Save size={15} />}
              loading={saving}
              onClick={() => void save()}
              disabled={saving || offline || dirty.size === 0}
            >
              {label('Save', '保存')}
            </Button>
          </>
        }
      />

      <div
        className="segmented auth-userid-tabs"
        role="tablist"
        aria-label={label('User Identification sections', '用户标识分区')}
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

      {offline ? (
        <Notice tone="warning">
          {label('Offline: editing is disabled.', '当前离线：编辑已禁用。')}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {label('Failed to load user identification settings: ', '用户标识设置读取失败：')}
            {error}
          </span>
          <button
            type="button"
            className="text-link auth-userid-retry"
            onClick={() => setReloadKey((value) => value + 1)}
          >
            {label('Retry', '重试')}
          </button>
        </Notice>
      ) : null}
      {loading ? (
        <section className="panel">
          <SkeletonRows rows={6} />
        </section>
      ) : null}
      {!loading && !error
        ? active === 'mapping'
          ? renderMapping()
          : renderSimpleTab()
        : null}
    </div>
  )
}
