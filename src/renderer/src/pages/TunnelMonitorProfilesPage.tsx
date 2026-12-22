import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Activity,
  Copy,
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
import './RoutingTimerProfilesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
type MonitorAction = 'wait-recover' | 'fail-over'

interface MonitorEditor {
  isNew: boolean
  originalName: string
  name: string
  interval: string
  threshold: string
  action: MonitorAction
  entry: XmlElement | null
}

const ACTION_OPTIONS: Array<{ value: MonitorAction; labelZh: string; labelEn: string; hintZh: string; hintEn: string }> = [
  { value: 'wait-recover', labelZh: '等待恢复（wait-recover）', labelEn: 'Wait Recover', hintZh: '隧道故障时保持接口状态，等待隧道恢复。', hintEn: 'Keep the interface up and wait for the tunnel to recover.' },
  { value: 'fail-over', labelZh: '故障切换（fail-over）', labelEn: 'Fail Over', hintZh: '探测失败时触发接口故障切换。', hintEn: 'Trigger interface failover when probes fail.' }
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

function readEditor(entry: XmlElement): Omit<MonitorEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  return {
    interval: readText(entry, 'interval') || '3',
    threshold: readText(entry, 'threshold') || '5',
    action: readText(entry, 'action') === 'fail-over' ? 'fail-over' : 'wait-recover'
  }
}

function applyEditor(editor: MonitorEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setText(entry, 'interval', editor.interval.trim())
  setText(entry, 'threshold', editor.threshold.trim())
  setText(entry, 'action', editor.action)
  return entry
}

export function TunnelMonitorProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'profiles' },
      { key: 'monitor-profile' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/profiles/monitor-profile`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<MonitorEditor | null>(null)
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
  }, [baseXPath, reloadKey, steps, vsysName])

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const data = readEditor(entry)
      return [entry.attributes.name ?? '', data.interval, data.threshold, data.action].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', interval: '3', threshold: '5', action: 'wait-recover', entry: null })
    setDirty(false)
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, name, ...readEditor(entry), entry: cloneElement(entry) })
    setDirty(false)
    setFormError('')
  }

  const copyEntry = (entry: XmlElement): void => {
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 31)
    setEditor({ isNew: true, originalName: '', name, ...readEditor(entry), entry: null })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<MonitorEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this monitor profile will be lost on close.' : '当前监视器配置文件的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a monitor profile name.' : '请输入监视器配置文件名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 31) {
      setFormError(isEnglish ? 'The name may contain up to 31 letters, numbers, dots, underscores or hyphens.' : '名称最多 31 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    const exists = entries.some((entry) => {
      const existingName = entry.attributes.name ?? ''
      if (!editor.isNew && existingName === editor.originalName) return false
      return existingName.toLowerCase() === name.toLowerCase()
    })
    if (exists) {
      setFormError(isEnglish ? `A monitor profile named “${name}” already exists.` : `已存在同名监视器配置文件“${name}”。`)
      return
    }
    if (!/^\d+$/.test(editor.interval.trim()) || Number(editor.interval) < 2 || Number(editor.interval) > 100) {
      setFormError(isEnglish ? 'Interval must be an integer between 2 and 100 seconds.' : '探测间隔必须是 2–100 秒的整数。')
      return
    }
    if (!/^\d+$/.test(editor.threshold.trim()) || Number(editor.threshold) < 2 || Number(editor.threshold) > 10) {
      setFormError(isEnglish ? 'Threshold must be an integer between 2 and 10 probes.' : '失败阈值必须是 2–10 次探测的整数。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyEditor({ ...editor, name })
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
            : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `Monitor profile “${name}” created (not yet committed).` : `已创建监视器配置文件“${name}”（尚未提交）。`
          : isEnglish ? `Monitor profile “${name}” saved (not yet committed).` : `已保存监视器配置文件“${name}”（尚未提交）。`,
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
      title: isEnglish ? 'Delete Monitor Profile' : '删除监视器配置文件',
      message: isEnglish ? `Delete monitor profile “${name}”?` : `确定删除监视器配置文件“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Tunnel monitoring entries referencing this profile may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此监视器配置文件的隧道监控可能受到影响。'],
      confirmLabel: isEnglish ? 'Delete Profile' : '删除配置文件',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `Monitor profile “${name}” deleted (not yet committed).` : `已删除监视器配置文件“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const actionLabel = (action: MonitorAction): string => {
    const option = ACTION_OPTIONS.find((item) => item.value === action)
    return option ? (isEnglish ? option.labelEn : option.labelZh) : action
  }

  return (
    <div className="page routing-timer-page tunnel-monitor-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > Network Profiles > Monitor' : '网络 > 网络配置文件 > 监视器'}
        title={isEnglish ? 'Monitor Profiles' : '监视器配置文件'}
        description={isEnglish ? 'Configure tunnel and interface monitoring profiles with probe interval, failure threshold and recovery/failover action.' : '配置隧道/接口监视器配置文件：探测间隔、失败阈值与等待恢复/故障切换动作。'}
        actions={<Badge tone="blue">Web UI</Badge>}
      />
      <section className="panel routing-timer-panel">
        <div className="panel-toolbar routing-timer-toolbar">
          <SearchInput value={query} onChange={setQuery} placeholder={isEnglish ? 'Search monitor profiles...' : '搜索监视器配置文件...'} />
          <div className="toolbar-meta routing-timer-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} profile(s)` : `共 ${filteredEntries.length} 个配置文件`}</span>
            <Button variant="secondary" icon={<RefreshCw size={14} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
              {isEnglish ? 'Refresh' : '刷新'}
            </Button>
            <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add Monitor Profile' : '新建监视器配置文件'}
            </Button>
          </div>
        </div>
        {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：监视器配置文件编辑已禁用。'}</Notice> : null}
        {error ? (
          <Notice tone="danger">
            {isEnglish ? 'Failed to load monitor profiles: ' : '监视器配置文件读取失败：'}{error}
            <button type="button" className="text-link routing-timer-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
          </Notice>
        ) : null}
        {loading ? (
          <SkeletonRows rows={4} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Activity size={26} />}
            title={query ? (isEnglish ? 'No matching monitor profiles' : '没有匹配的监视器配置文件') : (isEnglish ? 'No monitor profiles yet' : '还没有监视器配置文件')}
            description={isEnglish ? 'Create a profile with probe interval (2–100), threshold (2–10) and action (wait-recover or fail-over).' : '新建配置文件时填写探测间隔（2–100）、阈值（2–10）并选择等待恢复或故障切换动作。'}
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>{isEnglish ? 'Add Monitor Profile' : '新建监视器配置文件'}</Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table routing-timer-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                  <th>{isEnglish ? 'Monitoring Settings' : '监控参数'}</th>
                  <th>{isEnglish ? 'Action' : '动作'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const data = readEditor(entry)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="routing-timer-name">
                          <span className="routing-timer-icon"><Activity size={15} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td><span className="routing-timer-summary">{isEnglish ? `Interval ${data.interval}s · Threshold ${data.threshold}` : `间隔 ${data.interval} 秒 · 阈值 ${data.threshold}`}</span></td>
                      <td><Badge tone={data.action === 'fail-over' ? 'amber' : 'green'}>{actionLabel(data.action)}</Badge></td>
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
      </section>

      <Drawer
        open={editor !== null}
        title={editor ? (editor.isNew ? (isEnglish ? 'Add Monitor Profile' : '新建监视器配置文件') : (isEnglish ? `Edit “${editor.name}”` : `编辑“${editor.name}”`)) : ''}
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={700}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="routing-timer-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>{isEnglish ? 'Cancel' : '取消'}</Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>{isEnglish ? 'Save Monitor Profile' : '保存监视器配置文件'}</Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="routing-timer-editor">
            <section className="routing-timer-section">
              <div className="routing-timer-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <Field label={isEnglish ? 'Profile Name' : '配置文件名称'} required hint={isEnglish ? 'Up to 31 letters, numbers, ".", "_" and "-".' : '最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'}>
                <TextInput value={editor.name} autoFocus={editor.isNew} disabled={!editor.isNew} spellCheck={false} autoComplete="off" maxLength={31} placeholder={isEnglish ? 'for example MONITOR-DEFAULT' : '例如 MONITOR-DEFAULT'} aria-label="profile-name" onChange={(event) => updateEditor({ name: event.target.value })} />
              </Field>
            </section>
            <section className="routing-timer-section">
              <div className="routing-timer-section-head"><h3>{isEnglish ? 'Probe & Action' : '探测参数与动作'}</h3></div>
              <div className="routing-timer-grid">
                <Field label={isEnglish ? 'Probe Interval (seconds)' : '探测间隔（秒）'} hint={isEnglish ? '2–100; default 3.' : '2–100，默认 3。'}>
                  <TextInput value={editor.interval} inputMode="numeric" aria-label="interval" onChange={(event) => updateEditor({ interval: event.target.value.replace(/[^\d]/g, '') })} />
                </Field>
                <Field label={isEnglish ? 'Failure Threshold' : '失败阈值'} hint={isEnglish ? '2–10 probes; default 5.' : '2–10 次探测，默认 5。'}>
                  <TextInput value={editor.threshold} inputMode="numeric" aria-label="threshold" onChange={(event) => updateEditor({ threshold: event.target.value.replace(/[^\d]/g, '') })} />
                </Field>
                <Field label={isEnglish ? 'Action' : '动作'} hint={isEnglish ? 'Choose how the tunnel reacts after the threshold is reached.' : '达到阈值后隧道的处理方式。'}>
                  <SelectInput value={editor.action} aria-label="action" onChange={(event) => updateEditor({ action: event.target.value as MonitorAction })}>
                    {ACTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.labelZh}</option>)}
                  </SelectInput>
                </Field>
              </div>
              <div className="routing-timer-note">{isEnglish ? ACTION_OPTIONS.find((option) => option.value === editor.action)?.hintEn : ACTION_OPTIONS.find((option) => option.value === editor.action)?.hintZh}</div>
            </section>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="routing-timer-note">{isEnglish ? 'Only the candidate configuration is changed; unknown fields are preserved when editing.' : '仅修改候选配置；编辑已有配置文件时会保留未展示的字段。'}</div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
