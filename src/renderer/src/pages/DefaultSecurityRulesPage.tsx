import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Lock, Pencil, RefreshCw, Shield, ShieldCheck } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  emptyElement,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import {
  Badge,
  Button,
  Checkbox,
  Drawer,
  Field,
  IconButton,
  Notice,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './DefaultSecurityRulesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const BUILT_INS = [
  {
    name: 'intrazone-default',
    label: '区域内默认规则',
    labelEn: 'Intrazone Default',
    scope: '同一安全域',
    scopeEn: 'Same zone',
    order: '1',
    description: '用于同一安全域内未命中其他安全策略的流量。'
  },
  {
    name: 'interzone-default',
    label: '区域间默认规则',
    labelEn: 'Interzone Default',
    scope: '不同安全域',
    scopeEn: 'Between zones',
    order: '2',
    description: '用于不同安全域之间未命中其他安全策略的流量。'
  }
] as const

type BuiltInName = (typeof BUILT_INS)[number]['name']
type ActionValue = 'allow' | 'deny' | 'drop' | 'reset-client' | 'reset-server' | 'reset-both'

const ACTION_OPTIONS: Array<{ value: ActionValue; label: string; labelEn: string; tone: 'green' | 'red' | 'amber' | 'violet' }> = [
  { value: 'allow', label: '允许', labelEn: 'Allow', tone: 'green' },
  { value: 'deny', label: '拒绝', labelEn: 'Deny', tone: 'red' },
  { value: 'drop', label: '丢弃', labelEn: 'Drop', tone: 'amber' },
  { value: 'reset-client', label: '重置客户端', labelEn: 'Reset Client', tone: 'violet' },
  { value: 'reset-server', label: '重置服务端', labelEn: 'Reset Server', tone: 'violet' },
  { value: 'reset-both', label: '双向重置', labelEn: 'Reset Both', tone: 'violet' }
]

interface RuleEditor {
  name: BuiltInName
  action: ActionValue
  logStart: boolean
  logEnd: boolean
  logSetting: string
  icmpUnreachable: boolean
  profileSummary: string
  original: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

function setText(parent: XmlElement, tag: string, value: string): void {
  removeChildren(parent, tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}

function profileSummary(entry: XmlElement | null): string {
  const profileSetting = entry ? childOf(entry, 'profile-setting') : null
  if (!profileSetting) return ''
  const group = childOf(profileSetting, 'group')
  const groupMembers = group
    ? group.children.filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
    : []
  if (groupMembers.length > 0) return groupMembers.join('、')
  const profiles = childOf(profileSetting, 'profiles')
  if (!profiles) return ''
  const parts: string[] = []
  for (const child of profiles.children) {
    if (child.tag === 'member') {
      const text = child.text?.trim()
      if (text) parts.push(text)
    } else {
      const member = child.children.find((node) => node.tag === 'member' && node.text?.trim())
      if (member?.text?.trim()) parts.push(`${child.tag}: ${member.text.trim()}`)
    }
  }
  return parts.join('、')
}

function actionLabel(action: string, isEnglish: boolean): string {
  const found = ACTION_OPTIONS.find((option) => option.value === action)
  if (!found) return isEnglish ? 'Default (Allow)' : '系统默认（允许）'
  return isEnglish ? found.labelEn : found.label
}

function actionTone(action: string): 'green' | 'red' | 'amber' | 'violet' | 'neutral' {
  return ACTION_OPTIONS.find((option) => option.value === action)?.tone ?? 'green'
}

function buildRuleEntry(editor: RuleEditor): XmlElement {
  const entry = editor.original
    ? cloneElement(editor.original)
    : emptyElement('entry', { name: editor.name })
  setText(entry, 'action', editor.action)
  setText(entry, 'log-setting', editor.logSetting.trim())
  if (editor.logStart) setText(entry, 'log-start', 'yes')
  else removeChildren(entry, 'log-start')
  if (editor.logEnd) setText(entry, 'log-end', 'yes')
  else removeChildren(entry, 'log-end')
  if (editor.icmpUnreachable) setText(entry, 'icmp-unreachable', 'yes')
  else removeChildren(entry, 'icmp-unreachable')
  return entry
}

export function DefaultSecurityRulesPage(): JSX.Element {
  const { session, language, offline, notify } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsys },
      { key: 'rulebase' },
      { key: 'default-security-rules' },
      { key: 'rules' }
    ],
    [vsys]
  )
  const rulesBaseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/rulebase/default-security-rules/rules`
  const [entries, setEntries] = useState<Record<string, XmlElement>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [editor, setEditor] = useState<RuleEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [dirty, setDirty] = useState(false)

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: rulesBaseXPath }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        const map: Record<string, XmlElement> = {}
        for (const child of node?.children ?? []) {
          if (child.tag !== 'entry') continue
          const name = child.attributes.name?.trim()
          if (name === 'intrazone-default' || name === 'interzone-default') {
            map[name] = child
          }
        }
        setEntries(map)
      } catch (loadError) {
        if (cancelled) return
        setError(messageOf(loadError))
        setEntries({})
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey, rulesBaseXPath, steps])

  const openEdit = (name: BuiltInName): void => {
    const entry = entries[name] ?? null
    const rawAction = readText(entry, 'action')
    const action: ActionValue = ACTION_OPTIONS.some((option) => option.value === rawAction)
      ? (rawAction as ActionValue)
      : 'allow'
    setEditor({
      name,
      action,
      logStart: readText(entry, 'log-start') === 'yes',
      logEnd: readText(entry, 'log-end') === 'yes',
      logSetting: readText(entry, 'log-setting'),
      icmpUnreachable: readText(entry, 'icmp-unreachable') === 'yes',
      profileSummary: profileSummary(entry),
      original: entry ? cloneElement(entry) : null
    })
    setFormError('')
    setDirty(false)
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const update = (patch: Partial<RuleEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const logSetting = editor.logSetting.trim()
    if (logSetting && (!/^[A-Za-z0-9._-]+$/.test(logSetting) || logSetting.length > 63)) {
      setFormError(isEnglish ? 'Log setting name must be 1-63 letters, numbers, dots, underscores or hyphens.' : '日志设置名称需为 1–63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(logSetting) && logSetting) return
    setSaving(true)
    setFormError('')
    try {
      const entry = buildRuleEntry(editor)
      const exists = Boolean(entries[editor.name])
      await unwrap(
        window.pa.executeRawApi(
          exists
            ? {
                action: 'edit',
                xpath: `${rulesBaseXPath}/entry[@name='${editor.name}']`,
                element: serializeElement(entry)
              }
            : { action: 'set', xpath: rulesBaseXPath, element: serializeElement(entry) }
        )
      )
      notify(
        isEnglish
          ? `Default rule “${editor.name}” saved (not yet committed).`
          : `已保存默认规则“${editor.name}”（尚未提交）。`,
        'success'
      )
      closeEditor()
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const ed = editor ? BUILT_INS.find((item) => item.name === editor.name)! : null

  return (
    <div className="default-rules-page">
      <div className="default-rules-head">
        <p>{isEnglish ? 'Two built-in rules handle traffic that matches no explicit security policy; explicit overrides are optional.' : '当流量未命中任何显式安全策略时，由两条系统内置规则处理；可按需修改其动作与日志设置。'}</p>
        <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
          {isEnglish ? 'Refresh' : '刷新'}
        </Button>
      </div>

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：默认规则编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load default rules: ' : '默认规则读取失败：'}
          {error}
          <button type="button" className="text-link default-rules-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel default-rules-panel">
        {loading ? (
          <SkeletonRows rows={3} />
        ) : (
          <div className="table-wrap">
            <table className="data-table default-rules-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Order' : '顺序'}</th>
                  <th>{isEnglish ? 'Default Rule' : '规则名称'}</th>
                  <th>{isEnglish ? 'Scope' : '适用范围'}</th>
                  <th>{isEnglish ? 'Action' : '动作'}</th>
                  <th>{isEnglish ? 'Logging' : '日志'}</th>
                  <th>{isEnglish ? 'Source' : '配置来源'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {BUILT_INS.map((builtIn) => {
                  const entry = entries[builtIn.name] ?? null
                  const explicit = Boolean(entry)
                  const action = explicit ? readText(entry, 'action') || 'allow' : 'allow'
                  const logStart = explicit && readText(entry, 'log-start') === 'yes'
                  const logEnd = explicit && readText(entry, 'log-end') === 'yes'
                  const logSetting = explicit ? readText(entry, 'log-setting') : ''
                  const profile = profileSummary(entry)
                  return (
                    <tr key={builtIn.name}>
                      <td><span className="default-rule-order">{builtIn.order}</span></td>
                      <td>
                        <div className="default-rule-name">
                          <span className="default-rule-icon"><ShieldCheck size={16} /></span>
                          <span>
                            <strong>{isEnglish ? builtIn.labelEn : builtIn.label}</strong>
                            <code>{builtIn.name}</code>
                          </span>
                        </div>
                      </td>
                      <td>{isEnglish ? builtIn.scopeEn : builtIn.scope}</td>
                      <td><Badge tone={actionTone(action)}>{actionLabel(action, isEnglish)}</Badge></td>
                      <td>
                        {!explicit ? (
                          <span className="muted">{isEnglish ? 'System Default' : '系统默认'}</span>
                        ) : (
                          <div className="default-rule-tags">
                            {logStart ? <Badge tone="blue">{isEnglish ? 'Log Start' : '会话开始'}</Badge> : null}
                            {logEnd ? <Badge tone="blue">{isEnglish ? 'Log End' : '会话结束'}</Badge> : null}
                            {!logStart && !logEnd ? <span className="muted">{isEnglish ? 'Not specified' : '未显式开启'}</span> : null}
                            {logSetting ? <code>{logSetting}</code> : null}
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="default-rule-source">
                          {explicit ? (
                            <Badge tone="amber">{isEnglish ? 'Custom Override' : '已覆盖'}</Badge>
                          ) : (
                            <Badge tone="neutral">{isEnglish ? 'Built-in' : '内置'}</Badge>
                          )}
                          {profile ? <small>{profile}</small> : null}
                        </div>
                      </td>
                      <td className="col-actions">
                        <IconButton label={isEnglish ? `Edit ${builtIn.name}` : `编辑 ${builtIn.name}`} onClick={() => openEdit(builtIn.name)} disabled={offline || loading}>
                          <Pencil size={15} />
                        </IconButton>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor && ed
            ? isEnglish
              ? `Edit Default Rule “${editor.name}”`
              : `编辑默认规则“${ed.label}”`
            : ''
        }
        description={isEnglish ? 'Default rules cannot be added or deleted; changes are written to the candidate configuration after saving.' : '默认规则不能新增或删除；保存后仅覆盖其动作与日志等设置，并写入候选配置。'}
        width={620}
        onClose={closeEditor}
        footer={
          editor ? (
            <div className="default-rule-editor-footer">
              <Button variant="secondary" onClick={closeEditor} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Shield size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Default Rule' : '保存默认规则'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor && ed ? (
          <div className="default-rule-editor">
            <div className="default-rule-banner">
              <Lock size={15} />
              <div>
                <strong>{isEnglish ? ed.labelEn : ed.label} · <code>{ed.name}</code></strong>
                <p>{isEnglish ? ed.description : ed.description}</p>
              </div>
            </div>

            <section className="default-rule-section">
              <h3>{isEnglish ? 'Action' : '流量处理动作'}</h3>
              <Field label={isEnglish ? 'Action' : '匹配后的动作'} hint={isEnglish ? 'System default is Allow; choose Deny/Drop/Reset only when required.' : '系统默认为“允许”；仅在确有需要时改为拒绝、丢弃或重置。'}>
                <SelectInput value={editor.action} onChange={(event) => update({ action: event.target.value as ActionValue })}>
                  {ACTION_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>
                  ))}
                </SelectInput>
              </Field>
            </section>

            <section className="default-rule-section">
              <h3>{isEnglish ? 'Logging' : '日志设置'}</h3>
              <div className="default-rule-checks">
                <Checkbox
                  checked={editor.logStart}
                  onChange={(event) => update({ logStart: event.target.checked })}
                  label={isEnglish ? 'Log at session start' : '在会话开始时记录日志'}
                />
                <Checkbox
                  checked={editor.logEnd}
                  onChange={(event) => update({ logEnd: event.target.checked })}
                  label={isEnglish ? 'Log at session end' : '在会话结束时记录日志'}
                />
                <Checkbox
                  checked={editor.icmpUnreachable}
                  onChange={(event) => update({ icmpUnreachable: event.target.checked })}
                  label={isEnglish ? 'Send ICMP unreachable when dropped or reset' : '丢弃或重置时发送 ICMP 不可达报文'}
                />
              </div>
              <Field
                label={isEnglish ? 'Log Setting Profile (optional)' : '日志设置配置文件（可选）'}
                hint={isEnglish ? 'Leave empty to use the default log setting; enter an existing log setting name.' : '留空使用系统默认日志设置；如需指定，请填写已存在的日志设置名称。'}
              >
                <TextInput
                  value={editor.logSetting}
                  placeholder={isEnglish ? 'leave empty for default' : '留空使用默认'}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={63}
                  onChange={(event) => update({ logSetting: event.target.value })}
                />
              </Field>
              {editor.profileSummary ? (
                <div className="default-rule-profile-note">
                  {isEnglish ? 'Existing security profile binding: ' : '现有安全配置文件绑定：'}
                  <strong>{editor.profileSummary}</strong>
                  <span>{isEnglish ? ' (preserved when saving)' : '（保存时会原样保留）'}</span>
                </div>
              ) : null}
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="default-rule-note">
              {isEnglish ? 'Changes are written to the candidate configuration only and take effect after commit.' : '保存仅写入候选配置，不会自动提交；提交后生效。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
