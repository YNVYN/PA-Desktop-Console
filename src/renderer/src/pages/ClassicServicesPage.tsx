import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleMinus,
  CirclePlus,
  Copy,
  FileDown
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
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const DEVICE_NAME = 'localhost.localdomain'
type Protocol = 'tcp' | 'udp'
type ServiceRow = { entry: XmlElement; name: string; protocol: Protocol; port: string; sourcePort: string; override: boolean; timeout: string; description: string; tags: string[] }
type ServiceEditor = {
  isNew: boolean
  originalName: string
  name: string
  protocol: Protocol
  port: string
  sourcePort: string
  override: boolean
  timeout: string
  description: string
  tags: string[]
  entry: XmlElement | null
}

function readService(entry: XmlElement): { protocol: Protocol; port: string; sourcePort: string; override: boolean; timeout: string; description: string; tags: string[] } {
  const protocol = entry.children.find((child) => child.tag === 'protocol')
  const tcp = protocol?.children.find((child) => child.tag === 'tcp') ?? null
  const udp = protocol?.children.find((child) => child.tag === 'udp') ?? null
  const node = tcp ?? udp
  const kind: Protocol = tcp ? 'tcp' : 'udp'
  const port = node?.children.find((child) => child.tag === 'port')?.text?.trim() ?? ''
  const sourcePort = node?.children.find((child) => child.tag === 'source-port')?.text?.trim() ?? ''
  const overrideNode = node?.children.find((child) => child.tag === 'override')
  const yesNode = overrideNode?.children.find((child) => child.tag === 'yes')
  const timeout = yesNode?.children.find((child) => child.tag === 'timeout')?.text?.trim() ?? ''
  const tagsNode = entry.children.find((child) => child.tag === 'tag')
  return {
    protocol: kind,
    port,
    sourcePort,
    override: Boolean(yesNode),
    timeout: timeout || '3600',
    description: entry.children.find((child) => child.tag === 'description')?.text?.trim() ?? '',
    tags: (tagsNode?.children ?? []).filter((child) => child.tag === 'member').map((child) => child.text?.trim() ?? '').filter(Boolean)
  }
}
function applyService(editor: ServiceEditor): XmlElement {
  const entry = editor.isNew ? emptyElement('entry', { name: editor.name.trim() }) : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => !['description', 'tag', 'protocol'].includes(child.tag))
  if (editor.description.trim()) {
    const node = emptyElement('description')
    node.text = editor.description.trim()
    entry.children.push(node)
  }
  const protocol = emptyElement('protocol')
  const branch = emptyElement(editor.protocol)
  const existingProtocol = editor.entry?.children.find((child) => child.tag === 'protocol')?.children.find((child) => child.tag === editor.protocol)
  const existingOverride = existingProtocol?.children.find((child) => child.tag === 'override')?.children.find((child) => child.tag === 'yes')
  branch.children.push((() => { const node = emptyElement('port'); node.text = editor.port.trim(); return node })())
  if (editor.sourcePort.trim()) {
    const node = emptyElement('source-port')
    node.text = editor.sourcePort.trim()
    branch.children.push(node)
  }
  if (editor.override) {
    const override = emptyElement('override')
    const yes = existingOverride ? cloneElement(existingOverride) : emptyElement('yes')
    const timeout = emptyElement('timeout')
    timeout.text = editor.timeout.trim() || '3600'
    yes.children = [timeout, ...yes.children.filter((child) => child.tag !== 'timeout')]
    override.children.push(yes)
    branch.children.push(override)
  } else {
    const override = emptyElement('override')
    override.children.push(emptyElement('no'))
    branch.children.push(override)
  }
  protocol.children.push(branch)
  entry.children.push(protocol)
  if (editor.tags.length > 0) {
    const node = emptyElement('tag')
    for (const tag of editor.tags) {
      const member = emptyElement('member')
      member.text = tag
      node.children.push(member)
    }
    entry.children.push(node)
  }
  return entry
}
function validPortList(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  return trimmed.split(',').every((part) => {
    const token = part.trim()
    if (/^\d+$/.test(token)) return Number(token) <= 65535
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(token)
    return Boolean(range && Number(range[1]) <= 65535 && Number(range[2]) <= 65535 && Number(range[1]) <= Number(range[2]))
  })
}

export function ClassicServicesPage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'service' }
    ],
    []
  )
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/service`
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [tags, setTags] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<ServiceEditor | null>(null)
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
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']`
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const [result, tagResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: `${base}/tag` })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, steps)
        setEntries((node?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
        const tagSteps: PathStep[] = [{ key: 'devices' }, { key: 'entry', name: DEVICE_NAME }, { key: 'vsys' }, { key: 'entry', name: vsysName }, { key: 'tag' }]
        setTags((parseConfigResponse(tagResult.raw, tagSteps)?.children ?? []).filter((child) => child.tag === 'entry' && Boolean(child.attributes.name)).map((child) => child.attributes.name ?? '').sort((left, right) => left.localeCompare(right, undefined, { numeric: true })))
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

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = entries.map((entry) => {
      const name = entry.attributes.name ?? ''
      return { entry, name, ...readService(entry) } as ServiceRow
    }).sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }))
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, row.protocol, row.port, row.sourcePort, row.description, row.tags.join(' ')].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedEntries = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedEntries.length > 0
  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', protocol: 'tcp', port: '', sourcePort: '', override: false, timeout: '3600', description: '', tags: [], entry: null })
    setFormError('')
    setDirty(false)
  }
  const openEdit = (row: ServiceRow): void => {
    setEditor({ isNew: false, originalName: row.name, name: row.name, protocol: row.protocol, port: row.port, sourcePort: row.sourcePort, override: row.override, timeout: row.timeout, description: row.description, tags: [...row.tags], entry: cloneElement(row.entry) })
    setFormError('')
    setDirty(false)
  }
  const cloneSelected = (): void => {
    if (selectedEntries.length !== 1) return
    const row = selectedEntries[0]
    const name = uniqueCopyName(row.name, entries.map((entry) => entry.attributes.name ?? '').filter(Boolean), 63)
    setEditor({ isNew: true, originalName: '', name, protocol: row.protocol, port: row.port, sourcePort: row.sourcePort, override: row.override, timeout: row.timeout, description: row.description, tags: [...row.tags], entry: null })
    setFormError('')
    setDirty(false)
  }
  const updateEditor = (patch: Partial<ServiceEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }
  const toggleTag = (name: string, checked: boolean): void => {
    if (!editor) return
    updateEditor({ tags: checked ? [...new Set([...editor.tags, name])].sort() : editor.tags.filter((tag) => tag !== name) })
  }
  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish ? 'Changes to this service will be lost on close.' : '当前服务的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
  }
  const okDisabled = !editor || saving || !editor.name.trim() || !editor.port.trim()
  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a service name.' : '请输入服务名称。')
      return
    }
    if (!/^[A-Za-z0-9._-]{1,63}$/.test(name)) {
      setFormError(isEnglish ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.' : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。')
      return
    }
    if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A service with this name already exists.' : '已存在同名服务。')
      return
    }
    if (!validPortList(editor.port)) {
      setFormError(isEnglish ? 'Destination Port must be a port number, a range, or a comma-separated list.' : '目标端口必须是端口号、范围或以逗号分隔的列表。')
      return
    }
    if (editor.sourcePort.trim() && !validPortList(editor.sourcePort)) {
      setFormError(isEnglish ? 'Source Port must be a port number, a range, or a comma-separated list.' : '源端口必须是端口号、范围或以逗号分隔的列表。')
      return
    }
    if (editor.override && (!/^\d+$/.test(editor.timeout.trim()) || Number(editor.timeout) < 1 || Number(editor.timeout) > 604800)) {
      setFormError(isEnglish ? 'Timeout must be an integer between 1 and 604800 seconds.' : '超时时间必须是 1–604800 秒的整数。')
      return
    }
    if (editor.tags.length > 64) {
      setFormError(isEnglish ? 'Select at most 64 tags.' : '最多选择 64 个标记。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyService(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `Service “${name}” created (not yet committed).` : `已创建服务“${name}”（尚未提交）。`
        : isEnglish ? `Service “${name}” saved (not yet committed).` : `已保存服务“${name}”（尚未提交）。`, 'success')
      setEditor(null)
      setDirty(false)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }
  const deleteSelected = async (): Promise<void> => {
    if (offline || !hasSelection) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Service' : '删除服务',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete service “${selectedEntries[0].name}”?` : `确定删除服务“${selectedEntries[0].name}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected services?` : `确定删除选中的 ${selectedEntries.length} 个服务吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${row.name.replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} service(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个服务（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Protocol', 'Destination Port', 'Tags']
    const lines = rows.map((row) => [row.name, vsysName, row.protocol.toUpperCase(), row.port, row.tags.join('; ')].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'services.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 245, render: (row: ServiceRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button> },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 245, render: () => vsysName },
    { key: 'protocol', label: isEnglish ? 'PROTOCOL' : '协议', width: 245, render: (row: ServiceRow) => row.protocol.toUpperCase() },
    { key: 'port', label: isEnglish ? 'DESTINATION PORT' : '目标端口', width: 245, render: (row: ServiceRow) => row.port },
    { key: 'tags', label: isEnglish ? 'TAGS' : '标记', width: 245, render: (row: ServiceRow) => row.tags.join(', ') || '—' }
  ]
  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: cloneSelected, disabled: offline || selectedEntries.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-services-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：服务编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load services: ' : '服务读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid groups={[{ columns }]} rows={rows} rowKey={(row) => row.name} selectedKeys={selectedKeys} onSelectKeys={setSelectedKeys} loading={loading} isEnglish={isEnglish} />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'Service' : '服务'}
          isEnglish={isEnglish}
          onCancel={() => void requestClose()}
          onConfirm={() => void save()}
          confirmDisabled={okDisabled}
          width={700}
        >
          <div className="cwui-form">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-service-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Description' : '描述'}>
              <input id="cw-service-description" className="cwui-input" value={editor.description} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Protocol' : '协议'}>
              <div className="cwui-radio-row">
                <label className="cwui-check"><input id="cw-service-proto-tcp" type="radio" name="cw-service-protocol" checked={editor.protocol === 'tcp'} onChange={() => updateEditor({ protocol: 'tcp' })} /><span>TCP</span></label>
                <label className="cwui-check"><input id="cw-service-proto-udp" type="radio" name="cw-service-protocol" checked={editor.protocol === 'udp'} onChange={() => updateEditor({ protocol: 'udp' })} /><span>UDP</span></label>
              </div>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Destination Port' : '目标端口'}>
              <input id="cw-service-dest-port" className={`cwui-input ${!editor.port.trim() ? 'is-invalid' : ''}`} value={editor.port} spellCheck={false} placeholder="443" onChange={(event) => updateEditor({ port: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Source Port' : '源端口'}>
              <input id="cw-service-source-port" className="cwui-input" value={editor.sourcePort} spellCheck={false} placeholder={isEnglish ? 'Optional' : '可选'} onChange={(event) => updateEditor({ sourcePort: event.target.value })} />
            </CwFormRow>
            <div className="cwui-address-help">{isEnglish ? 'Port can be a single port #, range (1-65535), or comma separated (80, 8080, 443)' : '端口可以是单个端口号、范围（1-65535），或以逗号分隔的列表（80, 8080, 443）。'}</div>
            <CwFormRow label={isEnglish ? 'Session Timeout' : '会话超时'}>
              <div className="cwui-service-timeout">
                <div className="cwui-radio-row">
                  <label className="cwui-check"><input id="cw-service-inherit" type="radio" name="cw-service-timeout-mode" checked={!editor.override} onChange={() => updateEditor({ override: false })} /><span>{isEnglish ? 'Inherit from application' : '继承应用设置'}</span></label>
                  <label className="cwui-check"><input id="cw-service-override" type="radio" name="cw-service-timeout-mode" checked={editor.override} onChange={() => updateEditor({ override: true })} /><span>{isEnglish ? 'Override' : '覆盖'}</span></label>
                </div>
                {editor.override ? <input id="cw-service-timeout" className="cwui-input" value={editor.timeout} inputMode="numeric" onChange={(event) => updateEditor({ timeout: event.target.value.replace(/[^\d]/g, '') })} /> : null}
              </div>
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Tags' : '标记'}>
              {tags.length === 0 ? <div className="cwui-form-note">{isEnglish ? 'No tags available.' : '没有可用标记。'}</div> : (
                <div className="cwui-tag-box">
                  {tags.map((tag) => <label key={tag} className="cwui-check"><input type="checkbox" checked={editor.tags.includes(tag)} onChange={(event) => toggleTag(tag, event.target.checked)} /><span>{tag}</span></label>)}
                </div>
              )}
            </CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
