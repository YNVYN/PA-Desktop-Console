import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Pencil,
  Plus,
  RefreshCw,
  Timer,
  Trash2
} from 'lucide-react'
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
import { uniqueCopyName } from '../lib/copyName'
import { findWebUiPage, schemaPathToSteps } from '../lib/webuiConfig'
import {
  Badge,
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  Notice,
  PageHeader,
  SearchInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import { WebUiScopeEditor } from './WebUiScopeEditor'
import './RoutingTimerProfilesPage.css'

export interface TimerField {
  key: string
  zh: string
  en: string
  min: number
  max: number
  def: string
  kind?: 'int' | 'bool'
}

const OSPF_SPF_FIELDS: TimerField[] = [
  { key: 'lsa-interval', zh: 'LSA 间隔（秒）', en: 'LSA Interval (sec)', min: 1, max: 10, def: '5' },
  { key: 'spf-calculation-delay', zh: 'SPF 计算延迟（秒）', en: 'SPF Calculation Delay (sec)', min: 0, max: 600, def: '5' },
  { key: 'initial-hold-time', zh: '初始 Hold 时间（秒）', en: 'Initial Hold Time (sec)', min: 0, max: 600, def: '5' },
  { key: 'max-hold-time', zh: '最大 Hold 时间（秒）', en: 'Max Hold Time (sec)', min: 0, max: 600, def: '5' }
]

const OSPF_IF_FIELDS: TimerField[] = [
  { key: 'hello-interval', zh: 'Hello 间隔（秒）', en: 'Hello Interval (sec)', min: 1, max: 3600, def: '10' },
  { key: 'dead-counts', zh: '失效计数', en: 'Dead Counts', min: 3, max: 20, def: '4' },
  { key: 'retransmit-interval', zh: '重传间隔（秒）', en: 'Retransmit Interval (sec)', min: 1, max: 1800, def: '5' },
  { key: 'transit-delay', zh: '传输延迟（秒）', en: 'Transit Delay (sec)', min: 1, max: 1800, def: '1' },
  { key: 'gr-delay', zh: 'GR 延迟（秒）', en: 'GR Delay (sec)', min: 1, max: 10, def: '10' }
]

const RIP_FIELDS: TimerField[] = [
  { key: 'update-intervals', zh: '更新间隔（秒）', en: 'Update Interval (sec)', min: 5, max: 2147483647, def: '30' },
  { key: 'expire-intervals', zh: '过期间隔（秒）', en: 'Expire Interval (sec)', min: 5, max: 2147483647, def: '180' },
  { key: 'delete-intervals', zh: '删除间隔（秒）', en: 'Delete Interval (sec)', min: 5, max: 2147483647, def: '120' }
]

const PIM_FIELDS: TimerField[] = [
  { key: 'assert-interval', zh: 'Assert 间隔', en: 'Assert Interval', min: 1, max: 65534, def: '177' },
  { key: 'hello-interval', zh: 'Hello 间隔', en: 'Hello Interval', min: 1, max: 180, def: '30' },
  { key: 'join-prune-interval', zh: 'Join/Prune 间隔', en: 'Join/Prune Interval', min: 60, max: 600, def: '60' }
]

const BGP_FIELDS: TimerField[] = [
  { key: 'keep-alive-interval', zh: 'Keep-Alive 间隔（秒）', en: 'Keep-Alive Interval (sec)', min: 1, max: 1200, def: '30' },
  { key: 'hold-time', zh: 'Hold 时间（秒）', en: 'Hold Time (sec)', min: 3, max: 3600, def: '90' },
  { key: 'reconnect-retry-interval', zh: '重连重试间隔（秒）', en: 'Reconnect Retry Interval (sec)', min: 1, max: 3600, def: '15' },
  { key: 'open-delay-time', zh: 'Open 延迟时间（秒）', en: 'Open Delay Time (sec)', min: 0, max: 240, def: '0' },
  { key: 'min-route-adv-interval', zh: '最小路由通告间隔（秒）', en: 'Min Route Advertisement Interval (sec)', min: 1, max: 600, def: '30' }
]

const IGMP_FIELDS: TimerField[] = [
  { key: 'max-query-response-time', zh: '最大查询响应时间', en: 'Max Query Response Time', min: 1, max: 25, def: '10' },
  { key: 'query-interval', zh: '查询间隔', en: 'Query Interval', min: 1, max: 1800, def: '125' },
  { key: 'last-member-query-interval', zh: '最后成员查询间隔', en: 'Last Member Query Interval', min: 1, max: 25, def: '1' },
  { key: 'immediate-leave', zh: '立即离开', en: 'Immediate Leave', min: 0, max: 1, def: 'no', kind: 'bool' }
]

export interface RoutingTimerPageConfig {
  descriptionZh: string
  descriptionEn: string
  timerScopes: Record<string, TimerField[]>
}

export const PAGE_CONFIG: Record<string, RoutingTimerPageConfig> = {
  'network/routing/routing-profiles/bgp': {
    descriptionZh: '配置 BGP 定时器配置文件（Keep-Alive、Hold、重连/Open 延迟与最小路由通告间隔）；认证、地址族、阻尼、重分发与过滤等页签复用通用列表编辑器。',
    descriptionEn: 'Configure BGP timer profiles (keep-alive, hold, reconnect/open delay and minimum route advertisement interval); auth, address family, dampening, redistribution and filtering tabs reuse the generic list editor.',
    timerScopes: {
      'devices.entry.network.routing-profile.bgp.timer-profile': BGP_FIELDS
    }
  },
  'network/routing/routing-profiles/ospf': {
    descriptionZh: '配置 OSPF 全局 SPF 定时器与接口定时器配置文件；认证与重分发等其它页签复用通用列表编辑器。',
    descriptionEn: 'Configure OSPF global SPF timer and interface timer profiles; other tabs such as auth and redistribution reuse the generic list editor.',
    timerScopes: {
      'devices.entry.network.routing-profile.ospf.spf-timer-profile': OSPF_SPF_FIELDS,
      'devices.entry.network.routing-profile.ospf.if-timer-profile': OSPF_IF_FIELDS
    }
  },
  'network/routing/routing-profiles/ospfv3': {
    descriptionZh: '配置 OSPFv3 全局 SPF 定时器与接口定时器配置文件；认证与重分发等其它页签复用通用列表编辑器。',
    descriptionEn: 'Configure OSPFv3 global SPF timer and interface timer profiles; other tabs such as auth and redistribution reuse the generic list editor.',
    timerScopes: {
      'devices.entry.network.routing-profile.ospfv3.spf-timer-profile': OSPF_SPF_FIELDS,
      'devices.entry.network.routing-profile.ospfv3.if-timer-profile': OSPF_IF_FIELDS
    }
  },
  'network/routing/routing-profiles/ripv2': {
    descriptionZh: '配置 RIPv2 全局更新/过期/删除定时器；认证与重分发等其它页签复用通用列表编辑器。',
    descriptionEn: 'Configure RIPv2 global update/expire/delete timers; other tabs such as auth and redistribution reuse the generic list editor.',
    timerScopes: {
      'devices.entry.network.routing-profile.rip.global-timer-profile': RIP_FIELDS
    }
  },
  'network/routing/routing-profiles/multicast': {
    descriptionZh: '配置 IPv4 PIM 接口定时器与 IGMP 查询配置文件；MSDP 认证/定时器页签复用通用列表编辑器。',
    descriptionEn: 'Configure IPv4 PIM interface timers and IGMP query profiles; MSDP auth/timer tabs reuse the generic list editor.',
    timerScopes: {
      'devices.entry.network.routing-profile.multicast.pim-interface-timer-profile': PIM_FIELDS,
      'devices.entry.network.routing-profile.multicast.igmp-interface-query-profile': IGMP_FIELDS
    }
  }
}

export function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

export function removeChildren(parent: XmlElement, tag: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
}

export function setText(parent: XmlElement, tag: string, value: string): void {
  removeChildren(parent, tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  parent.children.push(node)
}

export function readText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

export function readBool(parent: XmlElement | null | undefined, tag: string): boolean {
  return readText(parent, tag) === 'yes'
}

type TimerValues = Record<string, string>

function readValues(entry: XmlElement, fields: TimerField[]): TimerValues {
  const values: TimerValues = {}
  for (const field of fields) {
    values[field.key] = field.kind === 'bool'
      ? (readBool(entry, field.key) ? 'yes' : 'no')
      : readText(entry, field.key) || field.def
  }
  return values
}

function defaultValueMap(fields: TimerField[]): TimerValues {
  const values: TimerValues = {}
  for (const field of fields) values[field.key] = field.def
  return values
}

interface TimerEditor {
  isNew: boolean
  originalName: string
  name: string
  values: TimerValues
  entry: XmlElement | null
}

interface TimerPanelProps {
  scopeKey: string
  steps: PathStep[]
  fields: TimerField[]
  isEnglish: boolean
}

function TimerProfilesPanel({ scopeKey, steps, fields, isEnglish }: TimerPanelProps): JSX.Element {
  const { offline, notify, confirm } = useApp()
  const baseXPath = useMemo(() => `/config${steps.map((step) => `/${step.key}${step.name !== undefined ? `[@name='${step.name}']` : ''}`).join('')}`, [steps])
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<TimerEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries([])
        else {
          setError(messageOf(loadError))
          setEntries([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [baseXPath, reloadKey, steps])

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((entry) => [entry.attributes.name ?? '', ...fields.map((field) => readText(entry, field.key))].join(' ').toLowerCase().includes(needle))
  }, [entries, fields, query])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', values: defaultValueMap(fields), entry: null })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, values: readValues(entry, fields), entry: cloneElement(entry) })
    setDirty(false)
    setFormError('')
  }

  const copyEntry = (entry: XmlElement): void => {
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 63)
    setEditor({ isNew: true, originalName: '', name, values: readValues(entry, fields), entry: null })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<TimerEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const updateValue = (key: string, value: string): void => {
    setEditor((current) => (current ? { ...current, values: { ...current.values, [key]: value } } : current))
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this timer profile will be lost on close.' : '当前定时器配置文件的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a profile name.' : '请输入配置文件名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 63) {
      setFormError(isEnglish ? 'The name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和连字符。')
      return
    }
    const exists = entries.some((entry) => {
      const existingName = entry.attributes.name ?? ''
      if (!editor.isNew && existingName === editor.originalName) return false
      return existingName.toLowerCase() === name.toLowerCase()
    })
    if (exists) {
      setFormError(isEnglish ? `A profile named “${name}” already exists.` : `已存在同名配置文件“${name}”。`)
      return
    }
    for (const field of fields) {
      if (field.kind === 'bool') continue
      const value = (editor.values[field.key] ?? '').trim()
      if (!/^\d+$/.test(value) || Number(value) < field.min || Number(value) > field.max) {
        setFormError(
          isEnglish
            ? `Value must be within the allowed range (${field.min}–${field.max}).`
            : `数值超出允许范围（${field.min}–${field.max}）。`
        )
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = editor.isNew
        ? emptyElement('entry', { name })
        : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
      entry.attributes.name = name
      for (const field of fields) {
        if (field.kind === 'bool') setText(entry, field.key, editor.values[field.key] === 'yes' ? 'yes' : 'no')
        else setText(entry, field.key, (editor.values[field.key] ?? field.def).trim())
      }
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `Profile “${name}” created (not yet committed).` : `已创建配置文件“${name}”（尚未提交）。`
          : isEnglish ? `Profile “${name}” saved (not yet committed).` : `已保存配置文件“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setDirty(false)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const removeEntry = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete Timer Profile' : '删除定时器配置文件',
      message: isEnglish ? `Delete profile “${name}”?` : `确定删除配置文件“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'OSPF/RIP/multicast protocol instances referencing this profile may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此配置文件的路由协议实例可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete Profile' : '删除配置文件',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `Profile “${name}” deleted (not yet committed).` : `已删除配置文件“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const summaryOf = (entry: XmlElement): string => {
    const values = readValues(entry, fields)
    return fields.map((field) => {
      if (field.kind === 'bool') {
        return `${isEnglish ? field.en : field.zh}: ${values[field.key] === 'yes' ? (isEnglish ? 'Yes' : '是') : (isEnglish ? 'No' : '否')}`
      }
      return `${isEnglish ? field.en : field.zh}: ${values[field.key]}`
    }).join(' · ')
  }

  return (
    <section className="panel routing-timer-panel">
      <div className="panel-toolbar routing-timer-toolbar">
        <SearchInput value={query} onChange={setQuery} placeholder={isEnglish ? 'Search timer profiles...' : '搜索定时器配置文件...'} />
        <div className="toolbar-meta routing-timer-toolbar-meta">
          <span>{isEnglish ? `${filteredEntries.length} profile(s)` : `共 ${filteredEntries.length} 个配置文件`}</span>
          <Button variant="secondary" icon={<RefreshCw size={14} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
          <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline || loading}>
            {isEnglish ? 'Add Timer Profile' : '新建定时器配置文件'}
          </Button>
        </div>
      </div>
      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：定时器配置文件编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load timer profiles: ' : '定时器配置文件读取失败：'}{error}
          <button type="button" className="text-link routing-timer-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}
      {loading ? (
        <SkeletonRows rows={4} />
      ) : filteredEntries.length === 0 ? (
        <EmptyState
          icon={<Timer size={26} />}
          title={query ? (isEnglish ? 'No matching timer profiles' : '没有匹配的定时器配置文件') : (isEnglish ? 'No timer profiles yet' : '还没有定时器配置文件')}
          description={isEnglish ? 'Create a profile with the timer values below; defaults and ranges follow the PAN-OS schema.' : '新建配置文件时填写定时器参数，默认值与允许范围来自本地 PAN-OS schema。'}
          action={
            query ? (
              <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
            ) : (
              <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>{isEnglish ? 'Add Timer Profile' : '新建定时器配置文件'}</Button>
            )
          }
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table routing-timer-table">
            <thead>
              <tr>
                <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                <th>{isEnglish ? 'Timer Values' : '定时器参数'}</th>
                <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
              </tr>
            </thead>
            <tbody>
              {filteredEntries.map((entry) => {
                const name = entry.attributes.name ?? ''
                return (
                  <tr key={name}>
                    <td>
                      <div className="routing-timer-name">
                        <span className="routing-timer-icon"><Timer size={15} /></span>
                        <strong>{name}</strong>
                      </div>
                    </td>
                    <td><span className="routing-timer-summary">{summaryOf(entry)}</span></td>
                    <td className="col-actions">
                      <div className="row-actions">
                        <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyEntry(entry)} disabled={offline || loading}><Copy size={15} /></IconButton>
                        <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}><Pencil size={15} /></IconButton>
                        <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeEntry(entry)} disabled={offline || loading}><Trash2 size={15} /></IconButton>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <Drawer
        open={editor !== null}
        title={editor ? (editor.isNew ? (isEnglish ? 'Add Timer Profile' : '新建定时器配置文件') : (isEnglish ? `Edit “${editor.name}”` : `编辑“${editor.name}”`)) : ''}
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={720}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="routing-timer-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>{isEnglish ? 'Cancel' : '取消'}</Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>{isEnglish ? 'Save Timer Profile' : '保存定时器配置文件'}</Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="routing-timer-editor" data-scope={scopeKey}>
            <section className="routing-timer-section">
              <div className="routing-timer-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <Field label={isEnglish ? 'Profile Name' : '配置文件名称'} required hint={isEnglish ? 'Up to 63 letters, numbers, ".", "_" and "-".' : '最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'}>
                <TextInput value={editor.name} autoFocus={editor.isNew} disabled={!editor.isNew} spellCheck={false} autoComplete="off" maxLength={63} placeholder={isEnglish ? 'for example OSPF-TIMER' : '例如 OSPF-TIMER'} aria-label="profile-name" onChange={(event) => updateEditor({ name: event.target.value })} />
              </Field>
            </section>
            <section className="routing-timer-section">
              <div className="routing-timer-section-head"><h3>{isEnglish ? 'Timer Values' : '定时器参数'}</h3></div>
              <div className="routing-timer-grid">
                {fields.map((field) => field.kind === 'bool' ? (
                  <div className="routing-timer-bool" key={field.key}>
                    <Checkbox
                      checked={editor.values[field.key] === 'yes'}
                      label={isEnglish ? field.en : field.zh}
                      onChange={(event) => updateValue(field.key, event.target.checked ? 'yes' : 'no')}
                    />
                  </div>
                ) : (
                  <Field
                    key={field.key}
                    label={isEnglish ? field.en : field.zh}
                    hint={`${field.min}–${field.max}${isEnglish ? `; default ${field.def}.` : `，默认 ${field.def}。`}`}
                  >
                    <TextInput
                      value={editor.values[field.key] ?? ''}
                      inputMode="numeric"
                      aria-label={field.key}
                      onChange={(event) => updateValue(field.key, event.target.value.replace(/[^\d]/g, ''))}
                    />
                  </Field>
                ))}
              </div>
            </section>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="routing-timer-note">{isEnglish ? 'Unknown fields on existing profiles are preserved when editing; only the candidate configuration is changed.' : '编辑已有配置文件时会保留未展示的字段；仅修改候选配置，不会自动提交。'}</div>
          </div>
        ) : null}
      </Drawer>
    </section>
  )
}

export function RoutingTimerProfilesPage({ pageId }: { pageId: string }): JSX.Element {
  const { language, session } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const page = useMemo(() => findWebUiPage(pageId), [pageId])
  const config = PAGE_CONFIG[pageId]
  const scopes = useMemo(() => {
    if (!page?.scopes) return []
    const out: Array<{ label: string; schema: string; steps: PathStep[] | null; fields: TimerField[] | undefined }> = []
    for (const scope of page.scopes) {
      out.push({
        label: language === 'en' ? scope.label : scope.labelZh || scope.label,
        schema: scope.schema,
        steps: schemaPathToSteps(scope.schema, vsys),
        fields: config?.timerScopes[scope.schema]
      })
    }
    return out
  }, [config, language, page, vsys])
  const [selected, setSelected] = useState(0)
  useEffect(() => {
    setSelected(0)
  }, [pageId])
  const active = scopes[Math.min(selected, Math.max(scopes.length - 1, 0))]

  if (!page || !config || !active) {
    return (
      <div className="page routing-timer-page">
        <Notice tone="warning">{isEnglish ? `Unsupported routing profile page: ${pageId}` : `不支持的路由配置文件页面：${pageId}`}</Notice>
      </div>
    )
  }

  return (
    <div className="page routing-timer-page">
      <PageHeader
        eyebrow={language === 'en' ? page.path : page.pathZh}
        title={language === 'en' ? page.title : page.titleZh}
        description={isEnglish ? config.descriptionEn : config.descriptionZh}
        actions={<Badge tone="blue">Web UI</Badge>}
      />
      {scopes.length > 1 ? (
        <div className="webui-scope-tabs" role="tablist" aria-label={isEnglish ? 'Routing profile sections' : '路由配置文件页签'}>
          {scopes.map((scope, index) => {
            const isActive = index === selected
            return (
              <button
                key={`${pageId}-${scope.schema}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`webui-scope-tab ${isActive ? 'is-active' : ''}`}
                onClick={() => setSelected(index)}
              >
                <span>{scope.label}</span>
                {isActive ? <span className="routing-timer-tab-mark">•</span> : null}
              </button>
            )
          })}
        </div>
      ) : null}
      <div className="routing-timer-scope" role="tabpanel" aria-label={active.label}>
        {active.fields && active.steps ? (
          <TimerProfilesPanel
            key={`${pageId}:${active.schema}`}
            scopeKey={active.schema}
            steps={active.steps}
            fields={active.fields}
            isEnglish={isEnglish}
          />
        ) : active.steps ? (
          <WebUiScopeEditor pageId={`${pageId}:${active.schema}`} scopeLabel={active.label} steps={active.steps} />
        ) : (
          <Notice tone="warning">{isEnglish ? 'Unable to resolve the schema path for this section.' : '无法解析该页签的 schema 路径。'}</Notice>
        )}
      </div>
    </div>
  )
}
