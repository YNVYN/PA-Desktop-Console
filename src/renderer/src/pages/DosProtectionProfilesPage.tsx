import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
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
import './DosProtectionProfilesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
type DosType = 'aggregate' | 'classified'
type FloodKey = 'tcp-syn' | 'udp' | 'icmp' | 'icmpv6' | 'other-ip'
type TcpSynMode = 'red' | 'syn-cookies'

interface FloodState {
  enabled: boolean
  mode: TcpSynMode
  alarmRate: string
  activateRate: string
  maximalRate: string
}

interface DosEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  type: DosType
  flood: Record<FloodKey, FloodState>
  sessionsEnabled: boolean
  maxSessions: string
  entry: XmlElement | null
}

const FLOOD_TYPES: Array<{ key: FloodKey; label: string; labelEn: string; hint: string; hintEn: string }> = [
  { key: 'tcp-syn', label: 'TCP SYN 泛洪', labelEn: 'TCP SYN Flood', hint: 'SYN 握手连接速率防护', hintEn: 'TCP SYN connection-rate protection' },
  { key: 'udp', label: 'UDP 泛洪', labelEn: 'UDP Flood', hint: 'UDP 报文速率防护', hintEn: 'UDP packet-rate protection' },
  { key: 'icmp', label: 'ICMP 泛洪', labelEn: 'ICMP Flood', hint: 'ICMPv4 报文速率防护', hintEn: 'ICMPv4 packet-rate protection' },
  { key: 'icmpv6', label: 'ICMPv6 泛洪', labelEn: 'ICMPv6 Flood', hint: 'ICMPv6 报文速率防护', hintEn: 'ICMPv6 packet-rate protection' },
  { key: 'other-ip', label: '其他 IP 泛洪', labelEn: 'Other IP Flood', hint: '非 TCP/UDP/ICMP 的 IP 流量', hintEn: 'Other IP traffic protection' }
]

const TYPE_OPTIONS: Array<{ id: DosType; label: string; labelEn: string; hint: string; hintEn: string }> = [
  { id: 'aggregate', label: '聚合防护', labelEn: 'Aggregate', hint: '对匹配的流量按整体速率应用阈值。', hintEn: 'Applies thresholds to the aggregate traffic rate.' },
  { id: 'classified', label: '分类防护', labelEn: 'Classified', hint: '按源/目的地址分类后应用阈值。', hintEn: 'Applies thresholds per classified source/destination.' }
]

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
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

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function defaultFlood(): Record<FloodKey, FloodState> {
  return Object.fromEntries(
    FLOOD_TYPES.map((item) => [
      item.key,
      {
        enabled: false,
        mode: 'red',
        alarmRate: '10000',
        activateRate: item.key === 'tcp-syn' ? '10000' : '10000',
        maximalRate: item.key === 'tcp-syn' ? '40000' : '40000'
      }
    ])
  ) as unknown as Record<FloodKey, FloodState>
}

function readFlood(entry: XmlElement | null): Record<FloodKey, FloodState> {
  const state = defaultFlood()
  const floodNode = entry ? childOf(entry, 'flood') : null
  if (!floodNode) return state
  for (const item of FLOOD_TYPES) {
    const node = childOf(floodNode, item.key)
    if (!node) continue
    const enabled = readText(node, 'enable') === 'yes'
    if (item.key === 'tcp-syn') {
      const red = childOf(node, 'red')
      const syn = childOf(node, 'syn-cookies')
      const branch = syn ? syn : red
      state[item.key] = {
        enabled,
        mode: syn ? 'syn-cookies' : 'red',
        alarmRate: readText(branch, 'alarm-rate') || '10000',
        activateRate: readText(branch, 'activate-rate') || (syn ? '0' : '10000'),
        maximalRate: readText(branch, 'maximal-rate') || (syn ? '1000000' : '40000')
      }
    } else {
      const red = childOf(node, 'red')
      state[item.key] = {
        enabled,
        mode: 'red',
        alarmRate: readText(red, 'alarm-rate') || '10000',
        activateRate: readText(red, 'activate-rate') || '10000',
        maximalRate: readText(red, 'maximal-rate') || '40000'
      }
    }
  }
  return state
}

function readSessions(entry: XmlElement | null): { enabled: boolean; max: string } {
  const resource = entry ? childOf(entry, 'resource') : null
  const sessions = resource ? childOf(resource, 'sessions') : null
  return {
    enabled: sessions ? readText(sessions, 'enabled') === 'yes' : false,
    max: (sessions ? readText(sessions, 'max-concurrent-limit') : '') || '32768'
  }
}

function applyFloodState(entry: XmlElement, flood: Record<FloodKey, FloodState>): void {
  let floodNode = childOf(entry, 'flood')
  const anyEnabled = FLOOD_TYPES.some((item) => flood[item.key].enabled)
  if (!floodNode && anyEnabled) {
    floodNode = emptyElement('flood')
    entry.children.push(floodNode)
  }
  if (!floodNode) return
  for (const item of FLOOD_TYPES) {
    const state = flood[item.key]
    let node = childOf(floodNode, item.key)
    if (!node) {
      if (!state.enabled) continue
      node = emptyElement(item.key)
      floodNode.children.push(node)
    }
    setText(node, 'enable', state.enabled ? 'yes' : 'no')
    if (!state.enabled) continue
    if (item.key === 'tcp-syn') {
      const existingBranch = childOf(node, state.mode)
      const branch = existingBranch ? cloneElement(existingBranch) : emptyElement(state.mode)
      setText(branch, 'alarm-rate', state.alarmRate)
      setText(branch, 'activate-rate', state.activateRate)
      setText(branch, 'maximal-rate', state.maximalRate)
      removeChildren(node, 'choice')
      removeChildren(node, 'red')
      removeChildren(node, 'syn-cookies')
      node.children.push(branch)
    } else {
      const existingRed = childOf(node, 'red')
      const red = existingRed ? cloneElement(existingRed) : emptyElement('red')
      setText(red, 'alarm-rate', state.alarmRate)
      setText(red, 'activate-rate', state.activateRate)
      setText(red, 'maximal-rate', state.maximalRate)
      removeChildren(node, 'red')
      node.children.push(red)
    }
  }
}

function applySessions(entry: XmlElement, enabled: boolean, maxSessions: string): void {
  let resource = childOf(entry, 'resource')
  let sessions = resource ? childOf(resource, 'sessions') : null
  if (!enabled && !sessions) return
  if (!resource) {
    resource = emptyElement('resource')
    entry.children.push(resource)
  }
  if (!sessions) {
    sessions = emptyElement('sessions')
    resource.children.push(sessions)
  }
  setText(sessions, 'enabled', enabled ? 'yes' : 'no')
  if (enabled) setText(sessions, 'max-concurrent-limit', maxSessions)
}

function applyEditor(editor: DosEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  setText(entry, 'type', editor.type)
  setText(entry, 'description', editor.description.trim())
  applyFloodState(entry, editor.flood)
  applySessions(entry, editor.sessionsEnabled, editor.maxSessions)
  return entry
}

export function DosProtectionProfilesPage(): JSX.Element {
  const { session, offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsys },
      { key: 'profiles' },
      { key: 'dos-protection' }
    ],
    [vsys]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/profiles/dos-protection`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<DosEditor | null>(null)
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
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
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
    const sorted = [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((entry) =>
      [entry.attributes.name ?? '', readText(entry, 'description'), readText(entry, 'type')]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [entries, query])

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      description: '',
      type: 'aggregate',
      flood: defaultFlood(),
      sessionsEnabled: false,
      maxSessions: '32768',
      entry: null
    })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    const sessions = readSessions(entry)
    setEditor({
      isNew: false,
      originalName: name,
      name,
      description: readText(entry, 'description'),
      type: readText(entry, 'type') === 'classified' ? 'classified' : 'aggregate',
      flood: readFlood(entry),
      sessionsEnabled: sessions.enabled,
      maxSessions: sessions.max,
      entry: cloneElement(entry)
    })
    setDirty(false)
    setFormError('')
  }

  const copyProfile = (entry: XmlElement): void => {
    const name = uniqueCopyName(
      entry.attributes.name ?? '',
      entries.map((item) => item.attributes.name ?? '').filter(Boolean),
      31
    )
    const sessions = readSessions(entry)
    setEditor({
      isNew: true,
      originalName: '',
      name,
      description: readText(entry, 'description'),
      type: readText(entry, 'type') === 'classified' ? 'classified' : 'aggregate',
      flood: readFlood(entry),
      sessionsEnabled: sessions.enabled,
      maxSessions: sessions.max,
      entry: null
    })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<DosEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const updateFlood = (key: FloodKey, patch: Partial<FloodState>): void => {
    if (!editor) return
    updateEditor({ flood: { ...editor.flood, [key]: { ...editor.flood[key], ...patch } } })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this DoS protection profile will be lost on close.' : '当前 DoS 保护配置文件的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const validRate = (value: string, min: number): boolean => /^\d+$/.test(value) && Number(value) >= min && Number(value) <= 2000000

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a profile name.' : '请输入配置文件名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 31) {
      setFormError(isEnglish ? 'Profile name must be 1–31 letters, numbers, dots, underscores or hyphens.' : '配置文件名称需为 1–31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A profile with this name already exists.' : '已存在同名配置文件。')
      return
    }
    if (editor.description.trim().length > 255) {
      setFormError(isEnglish ? 'Description cannot exceed 255 characters.' : '描述不能超过 255 个字符。')
      return
    }
    for (const item of FLOOD_TYPES) {
      const state = editor.flood[item.key]
      if (!state.enabled) continue
      const minActivate = item.key === 'tcp-syn' && state.mode === 'syn-cookies' ? 0 : 1
      if (!validRate(state.alarmRate, 0) || !validRate(state.activateRate, minActivate) || !validRate(state.maximalRate, 1)) {
        setFormError(isEnglish ? `${item.labelEn}: rates must be integers within 0–2000000 (activate/maximal limits apply).` : `${item.label}：告警、激活与最大速率必须是 0–2000000 的整数，且激活/最大速率需符合下限。`)
        return
      }
      if (Number(state.activateRate) > Number(state.maximalRate)) {
        setFormError(isEnglish ? `${item.labelEn}: activate rate cannot exceed maximal rate.` : `${item.label}：激活速率不能高于最大速率。`)
        return
      }
    }
    if (editor.sessionsEnabled) {
      if (!/^\d+$/.test(editor.maxSessions) || Number(editor.maxSessions) < 1 || Number(editor.maxSessions) > 4194304) {
        setFormError(isEnglish ? 'Session limit must be an integer between 1 and 4194304.' : '会话上限必须是 1–4194304 的整数。')
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `DoS protection profile “${name}” created (not yet committed).` : `已创建 DoS 保护配置文件“${name}”（尚未提交）。`
          : isEnglish ? `DoS protection profile “${name}” saved (not yet committed).` : `已保存 DoS 保护配置文件“${name}”（尚未提交）。`,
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

  const removeProfile = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete DoS Protection Profile' : '删除 DoS 保护配置文件',
      message: isEnglish ? `Delete profile “${name}”?` : `确定删除 DoS 保护配置文件“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Security policies or zone protection references may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此配置文件的策略或区域保护设置可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete Profile' : '删除配置文件',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(isEnglish ? `DoS protection profile “${name}” deleted (not yet committed).` : `已删除 DoS 保护配置文件“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const typeLabel = (type: string): string => {
    const option = TYPE_OPTIONS.find((item) => item.id === type)
    return isEnglish ? option?.labelEn ?? type : option?.label ?? type
  }

  const floodSummary = (entry: XmlElement): string => {
    const flood = readFlood(entry)
    const enabled = FLOOD_TYPES.filter((item) => flood[item.key].enabled)
    const session = readSessions(entry)
    const parts = enabled.map((item) => (isEnglish ? item.labelEn : item.label))
    if (session.enabled) parts.push(isEnglish ? `Sessions ${session.max}` : `会话 ${session.max}`)
    return parts.length > 0 ? parts.join(' · ') : isEnglish ? 'No protections enabled' : '未启用防护项'
  }

  return (
    <div className="page dos-protection-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Security Profiles > DoS Protection' : '对象 > 安全配置文件 > DoS 保护'}
        title={isEnglish ? 'DoS Protection' : 'DoS 保护'}
        description={isEnglish ? 'Configure flood protection thresholds and concurrent session limits for DoS protection profiles.' : '按流量类型配置泛洪防护阈值（告警、激活与最大速率），并可限制并发会话数量。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：DoS 保护编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load DoS protection profiles: ' : 'DoS 保护配置文件读取失败：'}
          {error}
          <button type="button" className="text-link dos-protection-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel dos-protection-panel">
        <div className="panel-toolbar dos-protection-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search DoS protection profiles...' : '搜索 DoS 保护配置文件...'}
          />
          <div className="toolbar-meta dos-protection-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} profile(s)` : `共 ${filteredEntries.length} 个配置文件`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add DoS Protection Profile' : '新建 DoS 保护配置文件'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<ShieldAlert size={26} />}
            title={query ? (isEnglish ? 'No matching profiles' : '没有匹配的配置文件') : (isEnglish ? 'No DoS protection profiles yet' : '还没有 DoS 保护配置文件')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile, choose aggregate or classified protection, enable flood types and set rate thresholds.'
                  : '新建配置文件后选择防护类型，勾选需要防护的流量类型并填写速率阈值即可，无需了解底层字段格式。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add DoS Protection Profile' : '新建 DoS 保护配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table dos-protection-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                  <th>{isEnglish ? 'Type' : '防护类型'}</th>
                  <th>{isEnglish ? 'Protection Summary' : '防护摘要'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const type = readText(entry, 'type') === 'classified' ? 'classified' : 'aggregate'
                  const enabledCount = FLOOD_TYPES.filter((item) => readFlood(entry)[item.key].enabled).length
                  const summary = floodSummary(entry)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="dos-protection-name">
                          <span className="dos-protection-icon"><ShieldAlert size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td><Badge tone={type === 'classified' ? 'violet' : 'blue'}>{typeLabel(type)}</Badge></td>
                      <td>
                        <div className="dos-protection-summary">
                          {enabledCount > 0 || readSessions(entry).enabled ? (
                            <>
                              <Badge tone="amber">{isEnglish ? `${enabledCount} flood type(s)` : `${enabledCount} 类泛洪防护`}</Badge>
                              <span>{summary}</span>
                            </>
                          ) : (
                            <span className="muted">{summary}</span>
                          )}
                        </div>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyProfile(entry)} disabled={offline || loading}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeProfile(entry)} disabled={offline || loading}>
                            <Trash2 size={15} />
                          </IconButton>
                        </div>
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
          editor
            ? editor.isNew
              ? isEnglish ? 'Add DoS Protection Profile' : '新建 DoS 保护配置文件'
              : isEnglish ? `Edit “${editor.name}”` : `编辑 DoS 保护配置文件“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={1040}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="dos-protection-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save DoS Protection Profile' : '保存 DoS 保护配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="dos-protection-editor">
            <section className="dos-protection-section">
              <div className="dos-protection-section-head">
                <h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3>
              </div>
              <div className="dos-protection-basic-grid">
                <Field
                  label={isEnglish ? 'Profile Name' : '配置文件名称'}
                  required
                  hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 31 characters, for example DOS-EDGE.' : '支持字母、数字、点、下划线和短横线，最多 31 个字符，例如 DOS-EDGE。'}
                >
                  <TextInput
                    value={editor.name}
                    autoFocus={editor.isNew}
                    disabled={!editor.isNew}
                    spellCheck={false}
                    autoComplete="off"
                    maxLength={31}
                    placeholder={isEnglish ? 'for example DOS-EDGE' : '例如 DOS-EDGE'}
                    onChange={(event) => updateEditor({ name: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Description (optional)' : '描述（可选）'} hint={isEnglish ? 'Maximum 255 characters.' : '最多 255 个字符，用于说明该配置文件的用途。'}>
                  <TextInput
                    value={editor.description}
                    maxLength={255}
                    placeholder={isEnglish ? 'Optional description' : '可选说明'}
                    onChange={(event) => updateEditor({ description: event.target.value })}
                  />
                </Field>
              </div>
              <div className="dos-protection-type-grid" role="radiogroup" aria-label={isEnglish ? 'Protection type' : '防护类型'}>
                {TYPE_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={editor.type === option.id}
                    className={`dos-protection-type-card ${editor.type === option.id ? 'is-selected' : ''}`}
                    onClick={() => updateEditor({ type: option.id })}
                  >
                    <span className="dos-protection-radio" aria-hidden="true" />
                    <span>
                      <strong>{isEnglish ? option.labelEn : option.label}</strong>
                      <small>{isEnglish ? option.hintEn : option.hint}</small>
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <section className="dos-protection-section">
              <div className="dos-protection-section-head">
                <div>
                  <h3>{isEnglish ? 'Flood Protection' : '泛洪防护'}</h3>
                  <p>{isEnglish ? 'Enable the traffic types to protect and set connection/packet rate thresholds in events per second (0–2,000,000).' : '勾选需要防护的流量类型并设置阈值（次/秒，范围 0–2,000,000）；激活速率不能高于最大速率。'}</p>
                </div>
              </div>
              <div className="dos-flood-wrap">
                <table className="dos-flood-table">
                  <thead>
                    <tr>
                      <th>{isEnglish ? 'Traffic Type' : '流量类型'}</th>
                      <th>{isEnglish ? 'Protect' : '启用'}</th>
                      <th>{isEnglish ? 'Mode' : '模式'}</th>
                      <th>{isEnglish ? 'Alarm Rate' : '告警速率'}</th>
                      <th>{isEnglish ? 'Activate Rate' : '激活速率'}</th>
                      <th>{isEnglish ? 'Maximal Rate' : '最大速率'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {FLOOD_TYPES.map((item) => {
                      const state = editor.flood[item.key]
                      return (
                        <tr key={item.key} className={state.enabled ? 'is-enabled' : ''}>
                          <td>
                            <strong>{isEnglish ? item.labelEn : item.label}</strong>
                            <small>{isEnglish ? item.hintEn : item.hint}</small>
                          </td>
                          <td>
                            <Checkbox
                              checked={state.enabled}
                              aria-label={isEnglish ? `Enable ${item.labelEn}` : `启用${item.label}`}
                              onChange={(event) => updateFlood(item.key, { enabled: event.target.checked })}
                            />
                          </td>
                          <td>
                            {item.key === 'tcp-syn' ? (
                              <select
                                className="select dos-flood-mode"
                                value={state.mode}
                                disabled={!state.enabled}
                                aria-label={isEnglish ? 'TCP SYN mode' : 'TCP SYN 模式'}
                                onChange={(event) => updateFlood(item.key, { mode: event.target.value as TcpSynMode })}
                              >
                                <option value="red">{isEnglish ? 'RED' : 'RED 随机早丢弃'}</option>
                                <option value="syn-cookies">{isEnglish ? 'SYN Cookies' : 'SYN Cookies'}</option>
                              </select>
                            ) : (
                              <span className="dos-flood-fixed-mode">RED</span>
                            )}
                          </td>
                          <td>
                            <TextInput
                              value={state.alarmRate}
                              inputMode="numeric"
                              disabled={!state.enabled}
                              aria-label={isEnglish ? `${item.labelEn} alarm rate` : `${item.label}告警速率`}
                              onChange={(event) => updateFlood(item.key, { alarmRate: event.target.value.replace(/[^\d]/g, '') })}
                            />
                          </td>
                          <td>
                            <TextInput
                              value={state.activateRate}
                              inputMode="numeric"
                              disabled={!state.enabled}
                              aria-label={isEnglish ? `${item.labelEn} activate rate` : `${item.label}激活速率`}
                              onChange={(event) => updateFlood(item.key, { activateRate: event.target.value.replace(/[^\d]/g, '') })}
                            />
                          </td>
                          <td>
                            <TextInput
                              value={state.maximalRate}
                              inputMode="numeric"
                              disabled={!state.enabled}
                              aria-label={isEnglish ? `${item.labelEn} maximal rate` : `${item.label}最大速率`}
                              onChange={(event) => updateFlood(item.key, { maximalRate: event.target.value.replace(/[^\d]/g, '') })}
                            />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="dos-protection-section">
              <div className="dos-protection-section-head">
                <div>
                  <h3>{isEnglish ? 'Session Resource Protection' : '会话资源保护'}</h3>
                  <p>{isEnglish ? 'Optionally protect against excessive concurrent sessions.' : '可选：按并发会话数量限制资源消耗；关闭时保留现有配置。'}</p>
                </div>
              </div>
              <div className="dos-session-row">
                <Checkbox
                  checked={editor.sessionsEnabled}
                  onChange={(event) => updateEditor({ sessionsEnabled: event.target.checked })}
                  label={isEnglish ? 'Limit Concurrent Sessions' : '限制并发会话数'}
                />
                <div className="dos-session-limit">
                  <Field label={isEnglish ? 'Max Concurrent Sessions' : '最大并发会话数'} hint={isEnglish ? '1–4,194,304; default 32768.' : '范围 1–4,194,304，默认 32768。'}>
                    <TextInput
                      value={editor.maxSessions}
                      inputMode="numeric"
                      disabled={!editor.sessionsEnabled}
                      onChange={(event) => updateEditor({ maxSessions: event.target.value.replace(/[^\d]/g, '') })}
                    />
                  </Field>
                </div>
              </div>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="dos-protection-editor-note">
              {isEnglish ? 'Block durations and other advanced fields are preserved when editing an existing profile.' : '编辑已有配置文件时，封锁时长等本页未展示的高级字段会原样保留。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
