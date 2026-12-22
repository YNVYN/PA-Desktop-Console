import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Network,
  Pencil,
  Plus,
  RefreshCw,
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
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './SctpProtectionProfilesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
type SctpAction = 'allow' | 'alert' | 'block'
type LogKey =
  | 'sctp-start'
  | 'sctp-end'
  | 'init-chunks'
  | 'heartbeat-chunks'
  | 'termination-chunks'
  | 'all-control-chunks'
  | 'state-failure-events'

interface PpidRule {
  key: string
  originalName: string
  ps: string
  action: SctpAction
  original?: XmlElement
}

interface SctpEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  unknownChunk: SctpAction
  chunkFlags: SctpAction
  invalidLength: SctpAction
  multihoming: string
  logs: Record<LogKey, boolean>
  ppidRules: PpidRule[]
  entry: XmlElement | null
}

const ACTION_OPTIONS: Array<{ value: SctpAction; label: string; labelEn: string }> = [
  { value: 'allow', label: '允许', labelEn: 'Allow' },
  { value: 'alert', label: '告警', labelEn: 'Alert' },
  { value: 'block', label: '阻止', labelEn: 'Block' }
]

const LOG_OPTIONS: Array<{ key: LogKey; label: string; labelEn: string; defaultOn: boolean }> = [
  { key: 'sctp-start', label: '关联开始时记录', labelEn: 'Log at Association Start', defaultOn: false },
  { key: 'sctp-end', label: '关联结束时记录', labelEn: 'Log at Association End', defaultOn: false },
  { key: 'init-chunks', label: '记录允许的初始化 Chunk', labelEn: 'Log Allowed Association Initialization Chunks', defaultOn: false },
  { key: 'heartbeat-chunks', label: '记录允许的心跳 Chunk', labelEn: 'Log Allowed Heartbeat Chunks', defaultOn: false },
  { key: 'termination-chunks', label: '记录允许的终止 Chunk', labelEn: 'Log Allowed Association Termination Chunks', defaultOn: false },
  { key: 'all-control-chunks', label: '记录所有控制 Chunk', labelEn: 'Log All Control Chunks', defaultOn: false },
  { key: 'state-failure-events', label: '记录状态失败事件', labelEn: 'Log State Failure Events', defaultOn: true }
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

function validAction(value: string): SctpAction {
  return value === 'alert' || value === 'block' ? value : 'allow'
}

function defaultLogs(): Record<LogKey, boolean> {
  return Object.fromEntries(LOG_OPTIONS.map((item) => [item.key, item.defaultOn])) as Record<LogKey, boolean>
}

function readEditorFields(entry: XmlElement): Omit<SctpEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  const inspection = childOf(entry, 'sctp-inspection')
  const validity = inspection ? childOf(inspection, 'validity-checks') : null
  const logSetting = inspection ? childOf(inspection, 'log-setting') : null
  const logs = defaultLogs()
  if (logSetting) {
    for (const item of LOG_OPTIONS) logs[item.key] = readText(logSetting, item.key) === 'yes'
  }
  const filtering = childOf(entry, 'sctp-filtering')
  const ppidContainer = filtering ? childOf(filtering, 'sctp-ppid') : null
  const ppidRules: PpidRule[] = (ppidContainer?.children ?? [])
    .filter((child) => child.tag === 'entry' && child.attributes.name)
    .map((child, index) => ({
      key: `${child.attributes.name ?? 'ppid'}-${index}`,
      originalName: child.attributes.name ?? '',
      ps: readText(child, 'ppid') || 'any',
      action: validAction(readText(child, 'action') || 'allow'),
      original: cloneElement(child)
    }))
  return {
    description: readText(entry, 'description'),
    unknownChunk: validAction(readText(validity, 'unknown-chunk') || 'allow'),
    chunkFlags: validAction(readText(validity, 'chunk-flags') || 'allow'),
    invalidLength: readText(validity, 'invalid-length') === 'block' ? 'block' : 'allow',
    multihoming: (inspection ? readText(inspection, 'multihoming') : '') || '4',
    logs,
    ppidRules
  }
}

function applyEditor(editor: SctpEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  setText(entry, 'description', editor.description.trim())

  let inspection = childOf(entry, 'sctp-inspection')
  if (!inspection) {
    inspection = emptyElement('sctp-inspection')
    entry.children.push(inspection)
  }
  let validity = childOf(inspection, 'validity-checks')
  if (!validity) {
    validity = emptyElement('validity-checks')
    inspection.children.push(validity)
  }
  setText(validity, 'unknown-chunk', editor.unknownChunk)
  setText(validity, 'chunk-flags', editor.chunkFlags)
  setText(validity, 'invalid-length', editor.invalidLength)
  setText(inspection, 'multihoming', editor.multihoming.trim())
  let logSetting = childOf(inspection, 'log-setting')
  if (!logSetting) {
    logSetting = emptyElement('log-setting')
    inspection.children.push(logSetting)
  }
  for (const item of LOG_OPTIONS) setText(logSetting, item.key, editor.logs[item.key] ? 'yes' : 'no')

  let filtering = childOf(entry, 'sctp-filtering')
  if (editor.ppidRules.length > 0) {
    if (!filtering) {
      filtering = emptyElement('sctp-filtering')
      entry.children.push(filtering)
    }
    removeChildren(filtering, 'sctp-ppid')
    const container = emptyElement('sctp-ppid')
    for (const rule of editor.ppidRules) {
      const ruleEntry = rule.original ? cloneElement(rule.original) : emptyElement('entry', { name: rule.originalName })
      ruleEntry.attributes.name = rule.originalName
      const ppid = rule.ps.trim()
      if (ppid && ppid !== 'any') setText(ruleEntry, 'ppid', ppid)
      else removeChildren(ruleEntry, 'ppid')
      setText(ruleEntry, 'action', rule.action)
      container.children.push(ruleEntry)
    }
    filtering.children.push(container)
  } else if (filtering) {
    removeChildren(filtering, 'sctp-ppid')
  }
  return entry
}

export function SctpProtectionProfilesPage(): JSX.Element {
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
      { key: 'sctp' }
    ],
    [vsys]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/profiles/sctp`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [sctpEnabled, setSctpEnabled] = useState<boolean | null>(null)
  const [enabling, setEnabling] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<SctpEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [newPpid, setNewPpid] = useState('any')
  const [newPpidAction, setNewPpidAction] = useState<SctpAction>('allow')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const settingSteps: PathStep[] = [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'deviceconfig' },
          { key: 'setting' },
          { key: 'sctp' }
        ]
        const [result, settingResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(
            window.pa.executeRawApi({
              action: 'get',
              xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/deviceconfig/setting/sctp`
            })
          ).catch((settingError) => {
            if (isMissingNodeError(settingError)) return { raw: '' } as { raw: string }
            throw settingError
          })
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries(
          (node?.children ?? []).filter(
            (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
          )
        )
        const settingNode = parseConfigResponse(settingResult.raw, settingSteps)
        setSctpEnabled(settingNode?.text?.trim() === 'yes')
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
    return sorted.filter((entry) => {
      const data = readEditorFields(entry)
      return [
        entry.attributes.name ?? '',
        data.description,
        ...data.ppidRules.map((rule) => `${rule.originalName} ${rule.ps} ${rule.action}`)
      ].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      description: '',
      unknownChunk: 'allow',
      chunkFlags: 'allow',
      invalidLength: 'allow',
      multihoming: '4',
      logs: defaultLogs(),
      ppidRules: [],
      entry: null
    })
    setDirty(false)
    setFormError('')
    setNewPpid('any')
    setNewPpidAction('allow')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({
      isNew: false,
      originalName: name,
      name,
      ...readEditorFields(entry),
      entry: cloneElement(entry)
    })
    setDirty(false)
    setFormError('')
    setNewPpid('any')
    setNewPpidAction('allow')
  }

  const copyProfile = (entry: XmlElement): void => {
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 20)
    setEditor({
      isNew: true,
      originalName: '',
      name,
      ...readEditorFields(entry),
      ppidRules: readEditorFields(entry).ppidRules.map((rule, index) => ({
        ...rule,
        key: `${rule.originalName}-copy-${index}`,
        original: rule.original ? cloneElement(rule.original) : undefined
      })),
      entry: null
    })
    setDirty(false)
    setFormError('')
    setNewPpid('any')
    setNewPpidAction('allow')
  }

  const updateEditor = (patch: Partial<SctpEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const nextRuleName = (editorValue: SctpEditor): string => {
    const names = new Set(editorValue.ppidRules.map((rule) => rule.originalName))
    for (let n = 1; n <= 192; n += 1) {
      const candidate = `ppid-${n}`
      if (!names.has(candidate)) return candidate
    }
    return `ppid-${Date.now().toString(36).slice(-4)}`
  }

  const addPpidRule = (): void => {
    if (!editor) return
    const value = newPpid.trim()
    if (!/^(any|\d{1,10})$/.test(value) || (value !== 'any' && Number(value) > 4294967295)) {
      setFormError(isEnglish ? 'PPID must be "any" or an integer between 0 and 4294967295.' : 'PPID 必须为 any 或 0–4294967295 之间的整数。')
      return
    }
    if (editor.ppidRules.length >= 192) {
      setFormError(isEnglish ? 'At most 192 PPID rules are supported.' : '最多支持 192 条 PPID 规则。')
      return
    }
    const name = nextRuleName(editor)
    updateEditor({ ppidRules: [...editor.ppidRules, { key: `${name}-${Date.now()}`, originalName: name, ps: value, action: newPpidAction }] })
    setNewPpid('any')
    setNewPpidAction('allow')
  }

  const updatePpidRule = (key: string, patch: Partial<PpidRule>): void => {
    if (!editor) return
    updateEditor({ ppidRules: editor.ppidRules.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)) })
  }

  const removePpidRule = (key: string): void => {
    if (!editor) return
    updateEditor({ ppidRules: editor.ppidRules.filter((rule) => rule.key !== key) })
  }

  const enableSctp = async (): Promise<void> => {
    if (enabling || offline) return
    setEnabling(true)
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'set',
          xpath: `/config/devices/entry[@name='${DEVICE_NAME}']/deviceconfig/setting`,
          element: '<sctp>yes</sctp>'
        })
      )
      notify(isEnglish ? 'SCTP security enabled (not yet committed).' : '已启用 SCTP 安全检查（尚未提交）。', 'success')
      reload()
    } catch (enableError) {
      notify(`${isEnglish ? 'Failed to enable SCTP security: ' : '启用 SCTP 安全检查失败：'}${messageOf(enableError)}`, 'error')
    } finally {
      setEnabling(false)
    }
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this SCTP protection profile will be lost on close.' : '当前 SCTP 保护配置文件的修改尚未保存，关闭后会丢失。',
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
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 20) {
      setFormError(isEnglish ? 'Profile name must be 1–20 letters, numbers, dots, underscores or hyphens.' : '配置文件名称需为 1–20 个字符，仅支持字母、数字、点、下划线和短横线。')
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
    if (!/^\d+$/.test(editor.multihoming) || Number(editor.multihoming) < 1 || Number(editor.multihoming) > 8) {
      setFormError(isEnglish ? 'Multihoming must be an integer between 1 and 8.' : '多宿主数量必须是 1–8 的整数。')
      return
    }
    const seenNames = new Set<string>()
    for (const rule of editor.ppidRules) {
      if (seenNames.has(rule.originalName)) {
        setFormError(isEnglish ? 'Duplicate PPID rule name.' : '存在重复的 PPID 规则名称。')
        return
      }
      seenNames.add(rule.originalName)
      const value = rule.ps.trim()
      if (!/^(any|\d{1,10})$/.test(value) || (value !== 'any' && Number(value) > 4294967295)) {
        setFormError(isEnglish ? 'Each PPID must be "any" or an integer between 0 and 4294967295.' : '每条规则的 PPID 必须为 any 或 0–4294967295 之间的整数。')
        return
      }
      if (!ACTION_OPTIONS.some((option) => option.value === rule.action)) {
        setFormError(isEnglish ? 'Invalid PPID action.' : 'PPID 动作无效。')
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
          ? isEnglish ? `SCTP protection profile “${name}” created (not yet committed).` : `已创建 SCTP 保护配置文件“${name}”（尚未提交）。`
          : isEnglish ? `SCTP protection profile “${name}” saved (not yet committed).` : `已保存 SCTP 保护配置文件“${name}”（尚未提交）。`,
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
      title: isEnglish ? 'Delete SCTP Protection Profile' : '删除 SCTP 保护配置文件',
      message: isEnglish ? `Delete SCTP protection profile “${name}”?` : `确定删除 SCTP 保护配置文件“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Security policies or profile groups referencing this profile may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此配置文件的安全策略或配置文件组可能受到影响。'],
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
      notify(isEnglish ? `SCTP protection profile “${name}” deleted (not yet committed).` : `已删除 SCTP 保护配置文件“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const actionLabel = (value: SctpAction): string => {
    const option = ACTION_OPTIONS.find((item) => item.value === value)
    return isEnglish ? option?.labelEn ?? value : option?.label ?? value
  }

  return (
    <div className="page sctp-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Security Profiles > SCTP Protection' : '对象 > 安全配置文件 > SCTP 保护'}
        title={isEnglish ? 'SCTP Protection' : 'SCTP 保护'}
        description={isEnglish ? 'Configure SCTP validity checks, multihoming limits, association logging and PPID filtering rules.' : '配置 SCTP 校验策略、多宿主数量、关联日志与 PPID 过滤规则；SS7/Diameter 高级规则在编辑时保留。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：SCTP 保护编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load SCTP protection profiles: ' : 'SCTP 保护配置文件读取失败：'}
          {error}
          <button type="button" className="text-link sctp-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      {!loading && sctpEnabled === false ? (
        <Notice tone="warning">
          <div className="sctp-enable-banner">
            <span>{isEnglish ? 'SCTP security is not enabled on this device; saving SCTP protection profiles will be rejected by PAN-OS.' : '设备的 SCTP 安全检查尚未启用，保存 SCTP 保护配置文件会被 PAN-OS 拒绝。'}</span>
            <Button variant="secondary" size="sm" loading={enabling} disabled={enabling || offline} onClick={() => void enableSctp()}>
              {isEnglish ? 'Enable SCTP Security' : '启用 SCTP 安全检查'}
            </Button>
          </div>
        </Notice>
      ) : null}

      <section className="panel sctp-panel">
        <div className="panel-toolbar sctp-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search SCTP profiles or PPID rules...' : '搜索 SCTP 配置文件或 PPID 规则...'}
          />
          <div className="toolbar-meta sctp-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} profile(s)` : `共 ${filteredEntries.length} 个配置文件`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add SCTP Profile' : '新建 SCTP 保护配置文件'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Network size={26} />}
            title={query ? (isEnglish ? 'No matching profiles' : '没有匹配的配置文件') : (isEnglish ? 'No SCTP protection profiles yet' : '还没有 SCTP 保护配置文件')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile to set validity actions, multihoming count, logging and PPID filtering without editing raw XML.'
                  : '新建配置文件即可设置校验动作、多宿主数量、日志开关与 PPID 过滤规则，无需编写底层 XML。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add SCTP Profile' : '新建 SCTP 保护配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table sctp-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                  <th>{isEnglish ? 'Description' : '描述'}</th>
                  <th>{isEnglish ? 'Inspection' : '检查策略'}</th>
                  <th>{isEnglish ? 'PPID Rules' : 'PPID 规则'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const data = readEditorFields(entry)
                  const enabledLogs = LOG_OPTIONS.filter((item) => data.logs[item.key]).length
                  return (
                    <tr key={name}>
                      <td>
                        <div className="sctp-name">
                          <span className="sctp-icon"><Network size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td className="sctp-desc">{data.description || <span className="muted">—</span>}</td>
                      <td>
                        <div className="sctp-summary">
                          <Badge tone={data.unknownChunk === 'allow' ? 'blue' : 'amber'}>{isEnglish ? `Unknown ${actionLabel(data.unknownChunk)}` : `未知 Chunk ${actionLabel(data.unknownChunk)}`}</Badge>
                          <Badge tone={data.chunkFlags === 'allow' ? 'blue' : 'amber'}>{isEnglish ? `Flags ${actionLabel(data.chunkFlags)}` : `标志位 ${actionLabel(data.chunkFlags)}`}</Badge>
                          <Badge tone={data.invalidLength === 'allow' ? 'blue' : 'red'}>{isEnglish ? `Length ${actionLabel(data.invalidLength)}` : `长度 ${actionLabel(data.invalidLength)}`}</Badge>
                          <span className="sctp-muted-line">{isEnglish ? `Multihoming ${data.multihoming} · Logs ${enabledLogs}/7` : `多宿主 ${data.multihoming} · 日志 ${enabledLogs}/7`}</span>
                        </div>
                      </td>
                      <td>{data.ppidRules.length > 0 ? <span className="sctp-rule-count">{data.ppidRules.length}</span> : <span className="muted">{isEnglish ? 'None' : '无'}</span>}</td>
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
              ? isEnglish ? 'Add SCTP Protection Profile' : '新建 SCTP 保护配置文件'
              : isEnglish ? `Edit “${editor.name}”` : `编辑 SCTP 保护配置文件“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={1040}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="sctp-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save SCTP Profile' : '保存 SCTP 保护配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="sctp-editor">
            <section className="sctp-section">
              <div className="sctp-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <div className="sctp-basic-grid">
                <Field
                  label={isEnglish ? 'Profile Name' : '配置文件名称'}
                  required
                  hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 20 characters, for example SCTP-EDGE.' : '支持字母、数字、点、下划线和短横线，最多 20 个字符，例如 SCTP-EDGE。'}
                >
                  <TextInput
                    value={editor.name}
                    autoFocus={editor.isNew}
                    disabled={!editor.isNew}
                    spellCheck={false}
                    autoComplete="off"
                    maxLength={20}
                    placeholder={isEnglish ? 'for example SCTP-EDGE' : '例如 SCTP-EDGE'}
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
            </section>

            <section className="sctp-section">
              <div className="sctp-section-head">
                <div>
                  <h3>{isEnglish ? 'SCTP Inspection' : 'SCTP 检查'}</h3>
                  <p>{isEnglish ? 'Choose actions for malformed SCTP chunks and the maximum number of multihoming addresses.' : '为异常 SCTP Chunk 选择处理动作，并设置允许的多宿主地址数量；校验策略与日志会写入检查配置。'}</p>
                </div>
              </div>
              <div className="sctp-check-grid">
                <Field label={isEnglish ? 'Unknown Chunk' : '未知 Chunk'} hint={isEnglish ? 'Action for unknown chunk types.' : '遇到未知 Chunk 类型时的处理动作。'}>
                  <SelectInput value={editor.unknownChunk} onChange={(event) => updateEditor({ unknownChunk: event.target.value as SctpAction })}>
                    {ACTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Chunk Flags' : 'Chunk 标志位'} hint={isEnglish ? 'Action for invalid chunk flag combinations.' : 'Chunk 标志位异常时的处理动作。'}>
                  <SelectInput value={editor.chunkFlags} onChange={(event) => updateEditor({ chunkFlags: event.target.value as SctpAction })}>
                    {ACTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Invalid Length' : '无效长度'} hint={isEnglish ? 'Action for chunks with invalid length.' : 'Chunk 长度无效时的处理动作（仅允许或阻止）。'}>
                  <SelectInput value={editor.invalidLength} onChange={(event) => updateEditor({ invalidLength: event.target.value as SctpAction })}>
                    <option value="allow">{isEnglish ? 'Allow' : '允许'}</option>
                    <option value="block">{isEnglish ? 'Block' : '阻止'}</option>
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Multihoming Addresses' : '多宿主地址数量'} hint={isEnglish ? 'Integer between 1 and 8; default 4.' : '1–8 的整数，默认 4。'}>
                  <TextInput
                    value={editor.multihoming}
                    inputMode="numeric"
                    maxLength={1}
                    onChange={(event) => updateEditor({ multihoming: event.target.value.replace(/[^\d]/g, '') })}
                  />
                </Field>
              </div>
              <div className="sctp-log-title">{isEnglish ? 'Association Logging' : '关联日志'}</div>
              <div className="sctp-log-grid">
                {LOG_OPTIONS.map((item) => (
                  <Checkbox
                    key={item.key}
                    checked={editor.logs[item.key]}
                    label={isEnglish ? item.labelEn : item.label}
                    onChange={(event) => updateEditor({ logs: { ...editor.logs, [item.key]: event.target.checked } })}
                  />
                ))}
              </div>
            </section>

            <section className="sctp-section">
              <div className="sctp-section-head">
                <div>
                  <h3>{isEnglish ? 'PPID Filtering' : 'PPID 过滤规则'}</h3>
                  <p>{isEnglish ? 'Match SCTP payload protocol identifiers and choose allow, alert or block; rule names are generated automatically.' : '按 SCTP 负载协议标识（PPID）匹配并设置允许/告警/阻止；规则名称自动生成，最多 192 条。'}</p>
                </div>
              </div>
              <div className="sctp-quick-row">
                <TextInput
                  value={newPpid}
                  placeholder={isEnglish ? 'PPID (any or 0–4294967295)' : 'PPID（any 或 0–4294967295）'}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={10}
                  aria-label={isEnglish ? 'New PPID' : '新 PPID'}
                  onChange={(event) => setNewPpid(event.target.value)}
                />
                <SelectInput value={newPpidAction} aria-label={isEnglish ? 'New PPID action' : '新 PPID 动作'} onChange={(event) => setNewPpidAction(event.target.value as SctpAction)}>
                  {ACTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}
                </SelectInput>
                <Button variant="secondary" icon={<Plus size={14} />} onClick={addPpidRule}>{isEnglish ? 'Add Rule' : '添加规则'}</Button>
              </div>
              <div className="sctp-quick-hint">{isEnglish ? 'PPID 132 or "any" are typical; non-numeric custom identifiers can be entered in the table after adding.' : '常用 PPID 如 132 或 any；添加后可在表格中直接修改。'}</div>
              {editor.ppidRules.length === 0 ? (
                <div className="sctp-empty-note">{isEnglish ? 'No PPID rules; all PPIDs are allowed by default.' : '尚未设置 PPID 规则，默认允许所有 PPID。'}</div>
              ) : (
                <div className="sctp-rule-wrap">
                  <table className="sctp-rule-table">
                    <thead>
                      <tr>
                        <th>{isEnglish ? 'Rule' : '规则'}</th>
                        <th>{isEnglish ? 'PPID' : 'PPID'}</th>
                        <th>{isEnglish ? 'Action' : '动作'}</th>
                        <th aria-label={isEnglish ? 'Remove' : '移除'} />
                      </tr>
                    </thead>
                    <tbody>
                      {editor.ppidRules.map((rule) => (
                        <tr key={rule.key}>
                          <td><code>{rule.originalName}</code></td>
                          <td>
                            <TextInput
                              value={rule.ps}
                              spellCheck={false}
                              maxLength={40}
                              aria-label={isEnglish ? `${rule.originalName} PPID` : `${rule.originalName} PPID`}
                              onChange={(event) => updatePpidRule(rule.key, { ps: event.target.value })}
                            />
                          </td>
                          <td>
                            <SelectInput
                              value={rule.action}
                              aria-label={isEnglish ? `${rule.originalName} action` : `${rule.originalName} 动作`}
                              onChange={(event) => updatePpidRule(rule.key, { action: event.target.value as SctpAction })}
                            >
                              {ACTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}
                            </SelectInput>
                          </td>
                          <td><IconButton label={isEnglish ? 'Remove PPID rule' : '移除 PPID 规则'} tone="danger" onClick={() => removePpidRule(rule.key)}><Trash2 size={14} /></IconButton></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="sctp-editor-note">
              {isEnglish ? 'SS7 and Diameter filtering entries are not shown here but are preserved when editing an existing profile.' : 'SS7 与 Diameter 过滤条目不在本页展示；编辑已有配置文件时会原样保留。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
