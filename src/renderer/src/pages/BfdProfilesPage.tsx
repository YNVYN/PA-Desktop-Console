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
import './BfdProfilesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
type BfdMode = 'active' | 'passive'

export interface BfdEditor {
  isNew: boolean
  originalName: string
  name: string
  mode: BfdMode
  minTx: string
  minRx: string
  multiplier: string
  holdTime: string
  multihop: boolean
  minReceivedTtl: string
  entry: XmlElement | null
}

const MODE_OPTIONS: Array<{ id: BfdMode; label: string; labelEn: string; hint: string; hintEn: string }> = [
  { id: 'active', label: '主动模式', labelEn: 'Active', hint: '主动发起 BFD 会话，适合大多数链路检测。', hintEn: 'Actively initiates BFD sessions; suitable for most links.' },
  { id: 'passive', label: '被动模式', labelEn: 'Passive', hint: '不主动发起会话，仅响应对端发起的 BFD 控制包。', hintEn: 'Does not initiate sessions; only responds to peer control packets.' }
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

export function readEditor(entry: XmlElement): Omit<BfdEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  const multihopNode = childOf(entry, 'multihop')
  return {
    mode: readText(entry, 'mode') === 'passive' ? 'passive' : 'active',
    minTx: readText(entry, 'min-tx-interval') || '1000',
    minRx: readText(entry, 'min-rx-interval') || '1000',
    multiplier: readText(entry, 'detection-multiplier') || '3',
    holdTime: readText(entry, 'hold-time') || '0',
    multihop: Boolean(multihopNode),
    minReceivedTtl: (multihopNode ? readText(multihopNode, 'min-received-ttl') : '') || '254'
  }
}

export function applyEditor(editor: BfdEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setText(entry, 'mode', editor.mode)
  setText(entry, 'min-tx-interval', editor.minTx.trim())
  setText(entry, 'min-rx-interval', editor.minRx.trim())
  setText(entry, 'detection-multiplier', editor.multiplier.trim())
  setText(entry, 'hold-time', editor.holdTime.trim())
  removeChildren(entry, 'multihop')
  if (editor.multihop) {
    const multihop = emptyElement('multihop')
    setText(multihop, 'min-received-ttl', editor.minReceivedTtl.trim())
    entry.children.push(multihop)
  }
  return entry
}

export function BfdProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'network' },
      { key: 'routing-profile' },
      { key: 'bfd' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/network/routing-profile/bfd`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<BfdEditor | null>(null)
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
    return sorted.filter((entry) => {
      const data = readEditor(entry)
      return [entry.attributes.name ?? '', data.mode, data.minTx, data.minRx, data.multiplier].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      mode: 'active',
      minTx: '1000',
      minRx: '1000',
      multiplier: '3',
      holdTime: '0',
      multihop: false,
      minReceivedTtl: '254',
      entry: null
    })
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
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 63)
    setEditor({ isNew: true, originalName: '', name, ...readEditor(entry), entry: null })
    setDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<BfdEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this BFD profile will be lost on close.' : '当前 BFD 配置文件的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }

  const inRange = (value: string, min: number, max: number): boolean => /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a BFD profile name.' : '请输入 BFD 配置文件名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 63) {
      setFormError(isEnglish ? 'Profile name must be 1–63 letters, numbers, dots, underscores or hyphens.' : '配置文件名称需为 1–63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A BFD profile with this name already exists.' : '已存在同名 BFD 配置文件。')
      return
    }
    if (!inRange(editor.minTx, 200, 10000)) {
      setFormError(isEnglish ? 'Minimum TX interval must be an integer between 200 and 10000 ms.' : '最小发送间隔必须是 200–10000 毫秒的整数。')
      return
    }
    if (!inRange(editor.minRx, 200, 10000)) {
      setFormError(isEnglish ? 'Minimum RX interval must be an integer between 200 and 10000 ms.' : '最小接收间隔必须是 200–10000 毫秒的整数。')
      return
    }
    if (!inRange(editor.multiplier, 2, 255)) {
      setFormError(isEnglish ? 'Detection multiplier must be an integer between 2 and 255.' : '检测倍数必须是 2–255 的整数。')
      return
    }
    if (!inRange(editor.holdTime, 0, 120000)) {
      setFormError(isEnglish ? 'Hold time must be an integer between 0 and 120000 ms.' : 'Hold 时间必须是 0–120000 毫秒的整数。')
      return
    }
    if (editor.multihop && !inRange(editor.minReceivedTtl, 1, 254)) {
      setFormError(isEnglish ? 'Minimum received TTL must be an integer between 1 and 254.' : '最小接收 TTL 必须是 1–254 的整数。')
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
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish ? `BFD profile “${name}” created (not yet committed).` : `已创建 BFD 配置文件“${name}”（尚未提交）。`
          : isEnglish ? `BFD profile “${name}” saved (not yet committed).` : `已保存 BFD 配置文件“${name}”（尚未提交）。`,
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
      title: isEnglish ? 'Delete BFD Profile' : '删除 BFD 配置文件',
      message: isEnglish ? `Delete BFD profile “${name}”?` : `确定删除 BFD 配置文件“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Routing protocols or interfaces referencing this BFD profile may be affected.']
        : ['删除会写入候选配置，提交后生效。', '引用此 BFD 配置文件的路由协议或接口可能受到影响。'],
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
      notify(isEnglish ? `BFD profile “${name}” deleted (not yet committed).` : `已删除 BFD 配置文件“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  return (
    <div className="page bfd-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > Routing Profiles > BFD' : '网络 > 路由配置文件 > BFD'}
        title={isEnglish ? 'BFD' : 'BFD'}
        description={isEnglish ? 'Configure Bidirectional Forwarding Detection profiles with operation mode, interval timers, detection multiplier and multihop TTL.' : '配置双向转发检测（BFD）配置文件：工作模式、发送/接收间隔、检测倍数、Hold 时间与多跳 TTL。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：BFD 配置文件编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load BFD profiles: ' : 'BFD 配置文件读取失败：'}
          {error}
          <button type="button" className="text-link bfd-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel bfd-panel">
        <div className="panel-toolbar bfd-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search BFD profiles...' : '搜索 BFD 配置文件...'}
          />
          <div className="toolbar-meta bfd-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} profile(s)` : `共 ${filteredEntries.length} 个配置文件`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add BFD Profile' : '新建 BFD 配置文件'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<Activity size={26} />}
            title={query ? (isEnglish ? 'No matching profiles' : '没有匹配的配置文件') : (isEnglish ? 'No BFD profiles yet' : '还没有 BFD 配置文件')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a BFD profile by choosing active/passive mode and entering timers in milliseconds.'
                  : '新建配置文件时选择主动/被动模式并填写毫秒级定时器即可，范围会自动校验。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add BFD Profile' : '新建 BFD 配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table bfd-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                  <th>{isEnglish ? 'Mode' : '模式'}</th>
                  <th>{isEnglish ? 'Timers (ms)' : '定时器（毫秒）'}</th>
                  <th>{isEnglish ? 'Detection' : '检测参数'}</th>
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
                        <div className="bfd-name">
                          <span className="bfd-icon"><Activity size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td><Badge tone={data.mode === 'passive' ? 'violet' : 'green'}>{data.mode === 'passive' ? (isEnglish ? 'Passive' : '被动') : (isEnglish ? 'Active' : '主动')}</Badge></td>
                      <td><span className="bfd-timers">TX {data.minTx} · RX {data.minRx} · Hold {data.holdTime}</span></td>
                      <td><span className="bfd-detect">×{data.multiplier}{data.multihop ? (isEnglish ? ` · Multihop TTL ${data.minReceivedTtl}` : ` · 多跳 TTL ${data.minReceivedTtl}`) : ''}</span></td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Copy ${name}` : `复制 ${name}`} onClick={() => copyEntry(entry)} disabled={offline || loading}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeEntry(entry)} disabled={offline || loading}>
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
              ? isEnglish ? 'Add BFD Profile' : '新建 BFD 配置文件'
              : isEnglish ? `Edit “${editor.name}”` : `编辑 BFD 配置文件“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={760}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="bfd-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save BFD Profile' : '保存 BFD 配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="bfd-editor">
            <section className="bfd-section">
              <div className="bfd-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <Field
                label={isEnglish ? 'Profile Name' : '配置文件名称'}
                required
                hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 63 characters, for example BFD-WAN.' : '支持字母、数字、点、下划线和短横线，最多 63 个字符，例如 BFD-WAN。'}
              >
                <TextInput
                  value={editor.name}
                  autoFocus={editor.isNew}
                  disabled={!editor.isNew}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={63}
                  placeholder={isEnglish ? 'for example BFD-WAN' : '例如 BFD-WAN'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
              <div className="bfd-mode-grid" role="radiogroup" aria-label={isEnglish ? 'BFD mode' : 'BFD 模式'}>
                {MODE_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={editor.mode === option.id}
                    className={`bfd-mode-card ${editor.mode === option.id ? 'is-selected' : ''}`}
                    onClick={() => updateEditor({ mode: option.id })}
                  >
                    <span className="bfd-radio" aria-hidden="true" />
                    <span>
                      <strong>{isEnglish ? option.labelEn : option.label}</strong>
                      <small>{isEnglish ? option.hintEn : option.hint}</small>
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <section className="bfd-section">
              <div className="bfd-section-head">
                <div>
                  <h3>{isEnglish ? 'Timers & Detection' : '定时器与检测'}</h3>
                  <p>{isEnglish ? 'All timer values are in milliseconds; detection timers multiply the negotiated interval.' : '所有时间单位为毫秒；检测倍数与协商间隔共同决定会话超时时间。'}</p>
                </div>
              </div>
              <div className="bfd-timer-grid">
                <Field label={isEnglish ? 'Minimum TX Interval (ms)' : '最小发送间隔（毫秒）'} hint={isEnglish ? '200–10000; default 1000.' : '200–10000，默认 1000。'}>
                  <TextInput value={editor.minTx} inputMode="numeric" aria-label={isEnglish ? 'Minimum TX interval' : '最小发送间隔'} onChange={(event) => updateEditor({ minTx: event.target.value.replace(/[^\d]/g, '') })} />
                </Field>
                <Field label={isEnglish ? 'Minimum RX Interval (ms)' : '最小接收间隔（毫秒）'} hint={isEnglish ? '200–10000; default 1000.' : '200–10000，默认 1000。'}>
                  <TextInput value={editor.minRx} inputMode="numeric" aria-label={isEnglish ? 'Minimum RX interval' : '最小接收间隔'} onChange={(event) => updateEditor({ minRx: event.target.value.replace(/[^\d]/g, '') })} />
                </Field>
                <Field label={isEnglish ? 'Detection Multiplier' : '检测倍数'} hint={isEnglish ? '2–255; default 3.' : '2–255，默认 3。'}>
                  <TextInput value={editor.multiplier} inputMode="numeric" aria-label={isEnglish ? 'Detection multiplier' : '检测倍数'} onChange={(event) => updateEditor({ multiplier: event.target.value.replace(/[^\d]/g, '') })} />
                </Field>
                <Field label={isEnglish ? 'Hold Time (ms)' : 'Hold 时间（毫秒）'} hint={isEnglish ? '0–120000; default 0.' : '0–120000，默认 0。'}>
                  <TextInput value={editor.holdTime} inputMode="numeric" aria-label={isEnglish ? 'Hold time' : 'Hold 时间'} onChange={(event) => updateEditor({ holdTime: event.target.value.replace(/[^\d]/g, '') })} />
                </Field>
              </div>
              <div className="bfd-multihop">
                <Checkbox
                  checked={editor.multihop}
                  label={isEnglish ? 'Enable Multihop' : '启用多跳（Multihop）'}
                  onChange={(event) => updateEditor({ multihop: event.target.checked })}
                />
                {editor.multihop ? (
                  <Field label={isEnglish ? 'Minimum Received TTL' : '最小接收 TTL'} hint={isEnglish ? '1–254; controls the minimum accepted TTL on received BFD packets.' : '1–254；限制接收 BFD 报文时可接受的最小 TTL。'}>
                    <TextInput value={editor.minReceivedTtl} inputMode="numeric" aria-label={isEnglish ? 'Minimum received TTL' : '最小接收 TTL'} onChange={(event) => updateEditor({ minReceivedTtl: event.target.value.replace(/[^\d]/g, '') })} />
                  </Field>
                ) : null}
              </div>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="bfd-editor-note">
              {isEnglish ? 'Values are validated against the local PAN-OS schema ranges before saving; only the candidate configuration is changed.' : '保存前会按照本地 PAN-OS schema 范围校验；仅修改候选配置，不会自动提交。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
