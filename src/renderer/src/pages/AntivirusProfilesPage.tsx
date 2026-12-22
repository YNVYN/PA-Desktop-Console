import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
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
import './AntivirusProfilesPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const KNOWN_DECODERS = ['http', 'ftp', 'smtp', 'imap', 'pop3', 'smb']
const KNOWN_APPLICATIONS = ['web-browsing', 'ftp', 'imap', 'pop3']

const ACTION_OPTIONS: Array<{ value: string; label: string; labelEn: string }> = [
  { value: 'default', label: '默认（按签名/平台）', labelEn: 'Default' },
  { value: 'allow', label: '允许', labelEn: 'Allow' },
  { value: 'alert', label: '仅告警', labelEn: 'Alert' },
  { value: 'drop', label: '丢弃', labelEn: 'Drop' },
  { value: 'reset-client', label: '重置客户端', labelEn: 'Reset Client' },
  { value: 'reset-server', label: '重置服务端', labelEn: 'Reset Server' },
  { value: 'reset-both', label: '双向重置', labelEn: 'Reset Both' }
]

interface DecoderRule {
  key: string
  name: string
  action: string
  wildfireAction: string
  original?: XmlElement
}

interface ApplicationRule {
  key: string
  name: string
  action: string
  original?: XmlElement
}

interface AvEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  packetCapture: boolean
  wfrtHoldMode: boolean
  decoders: DecoderRule[]
  applications: ApplicationRule[]
  entry: XmlElement | null
}

interface DecoderDraft {
  key: string
  name: string
  action: string
  wildfireAction: string
}

interface ApplicationDraft {
  key: string
  name: string
  action: string
}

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

function readRules(entry: XmlElement | null, createKey: () => string): Pick<AvEditor, 'decoders' | 'applications'> {
  const decoderNode = entry ? childOf(entry, 'decoder') : null
  const applicationNode = entry ? childOf(entry, 'application') : null
  return {
    decoders: (decoderNode?.children ?? [])
      .filter((child) => child.tag === 'entry' && child.attributes.name)
      .map((child) => ({
        key: `d-${createKey()}`,
        name: child.attributes.name ?? '',
        action: readText(child, 'action') || 'default',
        wildfireAction: readText(child, 'wildfire-action') || 'default',
        original: cloneElement(child)
      })),
    applications: (applicationNode?.children ?? [])
      .filter((child) => child.tag === 'entry' && child.attributes.name)
      .map((child) => ({
        key: `a-${createKey()}`,
        name: child.attributes.name ?? '',
        action: readText(child, 'action') || 'default',
        original: cloneElement(child)
      }))
  }
}

function buildDecoder(rule: DecoderRule): XmlElement {
  const entry = rule.original ? cloneElement(rule.original) : emptyElement('entry', { name: rule.name })
  entry.attributes.name = rule.name
  setText(entry, 'action', rule.action)
  setText(entry, 'wildfire-action', rule.wildfireAction)
  return entry
}

function buildApplication(rule: ApplicationRule): XmlElement {
  const entry = rule.original ? cloneElement(rule.original) : emptyElement('entry', { name: rule.name })
  entry.attributes.name = rule.name
  setText(entry, 'action', rule.action)
  return entry
}

function applyEditor(editor: AvEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  setText(entry, 'description', editor.description.trim())
  if (editor.packetCapture) setText(entry, 'packet-capture', 'yes')
  else removeChildren(entry, 'packet-capture')
  if (editor.wfrtHoldMode) setText(entry, 'wfrt-hold-mode', 'yes')
  else removeChildren(entry, 'wfrt-hold-mode')
  removeChildren(entry, 'decoder')
  removeChildren(entry, 'application')
  if (editor.decoders.length > 0) {
    const node = emptyElement('decoder')
    node.children = editor.decoders.map(buildDecoder)
    entry.children.push(node)
  }
  if (editor.applications.length > 0) {
    const node = emptyElement('application')
    node.children = editor.applications.map(buildApplication)
    entry.children.push(node)
  }
  return entry
}

export function AntivirusProfilesPage(): JSX.Element {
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
      { key: 'virus' }
    ],
    [vsys]
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsys}']/profiles/virus`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<AvEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [newDecoder, setNewDecoder] = useState('http')
  const [newDecoderAction, setNewDecoderAction] = useState('alert')
  const [newDecoderWildfire, setNewDecoderWildfire] = useState('default')
  const [newApp, setNewApp] = useState('web-browsing')
  const [newAppAction, setNewAppAction] = useState('alert')

  const nextKey = useCallback((): string => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, [])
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

  const decoderOptions = useMemo(() => {
    const values = new Set(KNOWN_DECODERS)
    if (editor) for (const item of editor.decoders) values.add(item.name)
    return [...values]
  }, [editor])

  const applicationOptions = useMemo(() => {
    const values = new Set(KNOWN_APPLICATIONS)
    if (editor) for (const item of editor.applications) values.add(item.name)
    return [...values]
  }, [editor])

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((entry) => {
      const rules = readRules(entry, () => '0')
      return [
        entry.attributes.name ?? '',
        readText(entry, 'description'),
        ...rules.decoders.map((item) => item.name),
        ...rules.applications.map((item) => item.name)
      ].join(' ').toLowerCase().includes(needle)
    })
  }, [entries, query])

  const openCreate = (): void => {
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      description: '',
      packetCapture: false,
      wfrtHoldMode: false,
      decoders: [],
      applications: [],
      entry: null
    })
    setDirty(false)
    setFormError('')
    setNewDecoder('http')
    setNewDecoderAction('alert')
    setNewDecoderWildfire('default')
    setNewApp('web-browsing')
    setNewAppAction('alert')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({
      isNew: false,
      originalName: name,
      name,
      description: readText(entry, 'description'),
      packetCapture: readText(entry, 'packet-capture') === 'yes',
      wfrtHoldMode: readText(entry, 'wfrt-hold-mode') === 'yes',
      ...readRules(entry, nextKey),
      entry: cloneElement(entry)
    })
    setDirty(false)
    setFormError('')
    setNewDecoder('http')
    setNewDecoderAction('alert')
    setNewDecoderWildfire('default')
    setNewApp('web-browsing')
    setNewAppAction('alert')
  }

  const copyProfile = (entry: XmlElement): void => {
    const name = uniqueCopyName(entry.attributes.name ?? '', entries.map((item) => item.attributes.name ?? '').filter(Boolean), 31)
    setEditor({
      isNew: true,
      originalName: '',
      name,
      description: readText(entry, 'description'),
      packetCapture: readText(entry, 'packet-capture') === 'yes',
      wfrtHoldMode: readText(entry, 'wfrt-hold-mode') === 'yes',
      ...readRules(entry, nextKey),
      entry: null
    })
    setDirty(false)
    setFormError('')
    setNewDecoder('http')
    setNewDecoderAction('alert')
    setNewDecoderWildfire('default')
    setNewApp('web-browsing')
    setNewAppAction('alert')
  }

  const updateEditor = (patch: Partial<AvEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const addDecoder = (): void => {
    if (!editor) return
    if (editor.decoders.some((item) => item.name === newDecoder)) {
      setFormError(isEnglish ? `Decoder “${newDecoder}” is already in the list.` : `解码器“${newDecoder}”已在列表中。`)
      return
    }
    updateEditor({
      decoders: [...editor.decoders, { key: `d-${nextKey()}`, name: newDecoder, action: newDecoderAction, wildfireAction: newDecoderWildfire }]
    })
    setFormError('')
  }

  const updateDecoder = (key: string, patch: Partial<DecoderRule>): void => {
    if (!editor) return
    updateEditor({ decoders: editor.decoders.map((item) => (item.key === key ? { ...item, ...patch } : item)) })
  }

  const removeDecoder = (key: string): void => {
    if (!editor) return
    updateEditor({ decoders: editor.decoders.filter((item) => item.key !== key) })
  }

  const addApplication = (): void => {
    if (!editor) return
    if (editor.applications.some((item) => item.name === newApp)) {
      setFormError(isEnglish ? `Application “${newApp}” is already in the list.` : `应用“${newApp}”已在列表中。`)
      return
    }
    updateEditor({ applications: [...editor.applications, { key: `a-${nextKey()}`, name: newApp, action: newAppAction }] })
    setFormError('')
  }

  const updateApplication = (key: string, patch: Partial<ApplicationRule>): void => {
    if (!editor) return
    updateEditor({ applications: editor.applications.map((item) => (item.key === key ? { ...item, ...patch } : item)) })
  }

  const removeApplication = (key: string): void => {
    if (!editor) return
    updateEditor({ applications: editor.applications.filter((item) => item.key !== key) })
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this antivirus profile will be lost on close.' : '当前防病毒配置文件的修改尚未保存，关闭后会丢失。',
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
    const decoderNames = new Set<string>()
    for (const item of editor.decoders) {
      if (!item.name || decoderNames.has(item.name)) {
        setFormError(isEnglish ? 'Duplicate or empty decoder entry.' : '解码器条目为空或重复。')
        return
      }
      decoderNames.add(item.name)
      if (!ACTION_OPTIONS.some((option) => option.value === item.action) || !ACTION_OPTIONS.some((option) => option.value === item.wildfireAction)) {
        setFormError(isEnglish ? `Invalid anti-virus action for decoder “${item.name}”.` : `解码器“${item.name}”的动作无效。`)
        return
      }
    }
    const appNames = new Set<string>()
    for (const item of editor.applications) {
      if (!item.name || appNames.has(item.name)) {
        setFormError(isEnglish ? 'Duplicate or empty application entry.' : '应用条目为空或重复。')
        return
      }
      appNames.add(item.name)
      if (!ACTION_OPTIONS.some((option) => option.value === item.action)) {
        setFormError(isEnglish ? `Invalid action for application “${item.name}”.` : `应用“${item.name}”的动作无效。`)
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
          ? isEnglish ? `Antivirus profile “${name}” created (not yet committed).` : `已创建防病毒配置文件“${name}”（尚未提交）。`
          : isEnglish ? `Antivirus profile “${name}” saved (not yet committed).` : `已保存防病毒配置文件“${name}”（尚未提交）。`,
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
      title: isEnglish ? 'Delete Antivirus Profile' : '删除防病毒配置文件',
      message: isEnglish ? `Delete antivirus profile “${name}”?` : `确定删除防病毒配置文件“${name}”吗？`,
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
      notify(isEnglish ? `Antivirus profile “${name}” deleted (not yet committed).` : `已删除防病毒配置文件“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const actionLabel = (value: string): string => {
    const option = ACTION_OPTIONS.find((item) => item.value === value)
    return isEnglish ? option?.labelEn ?? value : option?.label ?? value
  }

  const summary = (entry: XmlElement): string => {
    const rules = readRules(entry, () => '0')
    const parts: string[] = []
    if (rules.decoders.length > 0) parts.push(isEnglish ? `Decoders ${rules.decoders.length}` : `解码器 ${rules.decoders.length}`)
    if (rules.applications.length > 0) parts.push(isEnglish ? `Applications ${rules.applications.length}` : `应用 ${rules.applications.length}`)
    return parts.join(' · ')
  }

  return (
    <div className="page antivirus-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Security Profiles > Antivirus' : '对象 > 安全配置文件 > 防病毒'}
        title={isEnglish ? 'Antivirus' : '防病毒'}
        description={isEnglish ? 'Configure decoder and application exceptions with anti-virus and WildFire actions, packet capture and hold mode.' : '按解码器与应用设置防病毒及 WildFire 例外动作，并可开启数据包捕获与 WF-RT Hold 模式。'}
        actions={
          <Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：防病毒配置编辑已禁用。'}</Notice> : null}
      {error ? (
        <Notice tone="danger">
          {isEnglish ? 'Failed to load antivirus profiles: ' : '防病毒配置文件读取失败：'}
          {error}
          <button type="button" className="text-link antivirus-retry" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </Notice>
      ) : null}

      <section className="panel antivirus-panel">
        <div className="panel-toolbar antivirus-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search antivirus profiles or exceptions...' : '搜索防病毒配置文件或例外项...'}
          />
          <div className="toolbar-meta antivirus-toolbar-meta">
            <span>{isEnglish ? `${filteredEntries.length} profile(s)` : `共 ${filteredEntries.length} 个配置文件`}</span>
            <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>
              {isEnglish ? 'Add Antivirus Profile' : '新建防病毒配置文件'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck size={26} />}
            title={query ? (isEnglish ? 'No matching profiles' : '没有匹配的配置文件') : (isEnglish ? 'No antivirus profiles yet' : '还没有防病毒配置文件')}
            description={
              query
                ? isEnglish ? 'Try another search keyword.' : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile and optionally add decoder/application exceptions; built-in actions are validated automatically.'
                  : '新建配置文件后可选添加解码器/应用例外动作，并设置抓包与 Hold 模式；所有动作选项均已校验。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>{isEnglish ? 'Clear Search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={15} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add Antivirus Profile' : '新建防病毒配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table antivirus-table">
              <thead>
                <tr>
                  <th>{isEnglish ? 'Profile Name' : '配置文件名称'}</th>
                  <th>{isEnglish ? 'Description' : '描述'}</th>
                  <th>{isEnglish ? 'Options' : '选项'}</th>
                  <th>{isEnglish ? 'Exceptions' : '例外项'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((entry) => {
                  const name = entry.attributes.name ?? ''
                  const packetCapture = readText(entry, 'packet-capture') === 'yes'
                  const holdMode = readText(entry, 'wfrt-hold-mode') === 'yes'
                  const rules = summary(entry)
                  return (
                    <tr key={name}>
                      <td>
                        <div className="antivirus-name">
                          <span className="antivirus-icon"><ShieldCheck size={16} /></span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td className="antivirus-desc">{readText(entry, 'description') || <span className="muted">—</span>}</td>
                      <td>
                        <div className="antivirus-options">
                          {packetCapture ? <Badge tone="blue">{isEnglish ? 'Packet Capture' : '数据包捕获'}</Badge> : null}
                          {holdMode ? <Badge tone="violet">{isEnglish ? 'Hold Mode' : 'Hold 模式'}</Badge> : null}
                          {!packetCapture && !holdMode ? <span className="muted">—</span> : null}
                        </div>
                      </td>
                      <td>{rules ? <span className="antivirus-summary">{rules}</span> : <span className="muted">{isEnglish ? 'None' : '无'}</span>}</td>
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
              ? isEnglish ? 'Add Antivirus Profile' : '新建防病毒配置文件'
              : isEnglish ? `Edit “${editor.name}”` : `编辑防病毒配置文件“${editor.name}”`
            : ''
        }
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={1040}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="antivirus-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Antivirus Profile' : '保存防病毒配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="antivirus-editor">
            <section className="antivirus-section">
              <div className="antivirus-section-head"><h3>{isEnglish ? 'Basic Settings' : '基本信息'}</h3></div>
              <div className="antivirus-basic-grid">
                <Field
                  label={isEnglish ? 'Profile Name' : '配置文件名称'}
                  required
                  hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 31 characters, for example AV-DEFAULT.' : '支持字母、数字、点、下划线和短横线，最多 31 个字符，例如 AV-DEFAULT。'}
                >
                  <TextInput
                    value={editor.name}
                    autoFocus={editor.isNew}
                    disabled={!editor.isNew}
                    spellCheck={false}
                    autoComplete="off"
                    maxLength={31}
                    placeholder={isEnglish ? 'for example AV-DEFAULT' : '例如 AV-DEFAULT'}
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
              <div className="antivirus-toggles">
                <Checkbox
                  checked={editor.packetCapture}
                  onChange={(event) => updateEditor({ packetCapture: event.target.checked })}
                  label={isEnglish ? 'Packet Capture' : '启用数据包捕获'}
                />
                <Checkbox
                  checked={editor.wfrtHoldMode}
                  onChange={(event) => updateEditor({ wfrtHoldMode: event.target.checked })}
                  label={isEnglish ? 'WF-RT Hold Mode' : 'WF-RT Hold 模式'}
                />
              </div>
            </section>

            <section className="antivirus-section">
              <div className="antivirus-section-head">
                <div>
                  <h3>{isEnglish ? 'Decoder Exceptions' : '解码器例外'}</h3>
                  <p>{isEnglish ? 'Set anti-virus and WildFire actions per protocol decoder; actions not shown for existing entries are preserved.' : '按协议解码器设置防病毒与 WildFire 动作；编辑已有条目时未展示字段会原样保留。'}</p>
                </div>
              </div>
              <div className="antivirus-quick-row">
                <SelectInput value={newDecoder} onChange={(event) => setNewDecoder(event.target.value)} aria-label={isEnglish ? 'Decoder' : '解码器'}>
                  {decoderOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                </SelectInput>
                <SelectInput value={newDecoderAction} onChange={(event) => setNewDecoderAction(event.target.value)} aria-label={isEnglish ? 'Anti-virus action' : '防病毒动作'}>
                  {ACTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}
                </SelectInput>
                <SelectInput value={newDecoderWildfire} onChange={(event) => setNewDecoderWildfire(event.target.value)} aria-label={isEnglish ? 'WildFire action' : 'WildFire 动作'}>
                  {ACTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}
                </SelectInput>
                <Button variant="secondary" icon={<Plus size={14} />} onClick={addDecoder}>{isEnglish ? 'Add Decoder' : '添加解码器'}</Button>
              </div>
              {editor.decoders.length === 0 ? (
                <div className="antivirus-empty-note">{isEnglish ? 'No decoder exceptions; signature defaults apply.' : '尚未设置解码器例外，按默认签名动作处理。'}</div>
              ) : (
                <div className="antivirus-rule-wrap">
                  <table className="antivirus-rule-table">
                    <thead>
                      <tr>
                        <th>{isEnglish ? 'Decoder' : '解码器'}</th>
                        <th>{isEnglish ? 'Anti-virus Action' : '防病毒动作'}</th>
                        <th>{isEnglish ? 'WildFire Action' : 'WildFire 动作'}</th>
                        <th aria-label={isEnglish ? 'Remove' : '移除'} />
                      </tr>
                    </thead>
                    <tbody>
                      {editor.decoders.map((item) => (
                        <tr key={item.key}>
                          <td><code>{item.name}</code></td>
                          <td>
                            <SelectInput value={item.action} aria-label={isEnglish ? `${item.name} anti-virus action` : `${item.name} 防病毒动作`} onChange={(event) => updateDecoder(item.key, { action: event.target.value })}>
                              {ACTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}
                            </SelectInput>
                          </td>
                          <td>
                            <SelectInput value={item.wildfireAction} aria-label={isEnglish ? `${item.name} WildFire action` : `${item.name} WildFire 动作`} onChange={(event) => updateDecoder(item.key, { wildfireAction: event.target.value })}>
                              {ACTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}
                            </SelectInput>
                          </td>
                          <td><IconButton label={isEnglish ? 'Remove decoder' : '移除解码器'} tone="danger" onClick={() => removeDecoder(item.key)}><Trash2 size={14} /></IconButton></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="antivirus-section">
              <div className="antivirus-section-head">
                <div>
                  <h3>{isEnglish ? 'Application Exceptions' : '应用例外'}</h3>
                  <p>{isEnglish ? 'Set the anti-virus action for specific applications.' : '为特定应用程序单独设置防病毒动作，覆盖默认处理方式。'}</p>
                </div>
              </div>
              <div className="antivirus-quick-row is-app">
                <SelectInput value={newApp} onChange={(event) => setNewApp(event.target.value)} aria-label={isEnglish ? 'Application' : '应用'}>
                  {applicationOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                </SelectInput>
                <SelectInput value={newAppAction} onChange={(event) => setNewAppAction(event.target.value)} aria-label={isEnglish ? 'Application action' : '应用动作'}>
                  {ACTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}
                </SelectInput>
                <Button variant="secondary" icon={<Plus size={14} />} onClick={addApplication}>{isEnglish ? 'Add Application' : '添加应用'}</Button>
              </div>
              {editor.applications.length === 0 ? (
                <div className="antivirus-empty-note">{isEnglish ? 'No application exceptions.' : '尚未设置应用例外。'}</div>
              ) : (
                <div className="antivirus-rule-wrap">
                  <table className="antivirus-rule-table is-app">
                    <thead>
                      <tr>
                        <th>{isEnglish ? 'Application' : '应用'}</th>
                        <th>{isEnglish ? 'Action' : '动作'}</th>
                        <th aria-label={isEnglish ? 'Remove' : '移除'} />
                      </tr>
                    </thead>
                    <tbody>
                      {editor.applications.map((item) => (
                        <tr key={item.key}>
                          <td><code>{item.name}</code></td>
                          <td>
                            <SelectInput value={item.action} aria-label={isEnglish ? `${item.name} action` : `${item.name} 动作`} onChange={(event) => updateApplication(item.key, { action: event.target.value })}>
                              {ACTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{isEnglish ? option.labelEn : option.label}</option>)}
                            </SelectInput>
                          </td>
                          <td><IconButton label={isEnglish ? 'Remove application' : '移除应用'} tone="danger" onClick={() => removeApplication(item.key)}><Trash2 size={14} /></IconButton></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="antivirus-editor-note">
              {isEnglish ? 'Decoder/application choices are based on keywords accepted by this PAN-OS version; existing names are preserved and can be changed inline. MLAV and other advanced fields are preserved when editing.' : '解码器/应用候选项基于当前 PAN-OS 版本实测可接受的关键字；已有名称会保留并可内联修改。编辑已有配置文件时，MLAV 等高级字段会原样保留。'}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
