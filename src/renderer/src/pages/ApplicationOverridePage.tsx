import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CircleCheck,
  CircleSlash,
  Copy,
  Layers,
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
import { COMMON_APPLICATIONS } from '../lib/constants'
import {
  Badge,
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  Field,
  IconButton,
  MultiSelect,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  Textarea,
  TextInput
} from '../components/ui'
import './ApplicationOverridePage.css'

const DEVICE_NAME = 'localhost.localdomain'
type TabKey = 'general' | 'source' | 'destination' | 'protocol'

interface AppOverrideRow {
  entry: XmlElement
  key: string
  name: string
  index: number
  tags: string[]
  description: string
  groupTag: string
  from: string[]
  source: string[]
  to: string[]
  destination: string[]
  protocol: string
  port: string
  application: string
  disabled: boolean
  negateSource: boolean
  negateDestination: boolean
}

interface AppOverrideEditor extends Omit<AppOverrideRow, 'entry'> {
  isNew: boolean
  originalName: string
  entry: XmlElement | null
}

interface Options {
  zone: string[]
  address: string[]
  application: string[]
  tag: string[]
}

const EMPTY_OPTIONS: Options = { zone: ['any'], address: ['any'], application: [], tag: [] }
const EMPTY_EDITOR: AppOverrideEditor = {
  isNew: true,
  originalName: '',
  entry: null,
  key: '',
  name: '',
  index: 1,
  tags: [],
  description: '',
  groupTag: '',
  from: ['any'],
  source: ['any'],
  to: ['any'],
  destination: ['any'],
  protocol: 'tcp',
  port: '',
  application: '',
  disabled: false,
  negateSource: false,
  negateDestination: false
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function readMembers(entry: XmlElement, tag: string, fallback: string[]): string[] {
  const node = childOf(entry, tag)
  if (!node) return [...fallback]
  const values = node.children
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
  return values.length > 0 ? values : [...fallback]
}

function readAppOverride(entry: XmlElement, index: number): AppOverrideRow {
  const name = entry.attributes.name ?? ''
  return {
    entry,
    key: name,
    name,
    index,
    tags: readMembers(entry, 'tag', []),
    description: readText(entry, 'description'),
    groupTag: readText(entry, 'group-tag'),
    from: readMembers(entry, 'from', ['any']),
    source: readMembers(entry, 'source', ['any']),
    to: readMembers(entry, 'to', ['any']),
    destination: readMembers(entry, 'destination', ['any']),
    protocol: readText(entry, 'protocol', 'tcp'),
    port: readText(entry, 'port'),
    application: readText(entry, 'application'),
    disabled: readText(entry, 'disabled') === 'yes',
    negateSource: readText(entry, 'negate-source') === 'yes',
    negateDestination: readText(entry, 'negate-destination') === 'yes'
  }
}

function toEditor(row: AppOverrideRow): AppOverrideEditor {
  return {
    ...row,
    isNew: false,
    originalName: row.name,
    tags: [...row.tags],
    from: [...row.from],
    source: [...row.source],
    to: [...row.to],
    destination: [...row.destination],
    entry: cloneElement(row.entry)
  }
}

function setMembers(entry: XmlElement, tag: string, values: string[]): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  const list = values.map((value) => value.trim()).filter(Boolean)
  if (list.length === 0) return
  const node = emptyElement(tag)
  for (const value of list) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  entry.children.push(node)
}

function setLeaf(entry: XmlElement, tag: string, value: string): void {
  entry.children = entry.children.filter((child) => child.tag !== tag)
  if (!value) return
  const node = emptyElement(tag)
  node.text = value
  entry.children.push(node)
}

function setBool(entry: XmlElement, tag: string, value: boolean): void {
  setLeaf(entry, tag, value ? 'yes' : '')
}

function normalizeValues(values: string[]): string[] {
  if (values.length === 0) return ['any']
  return values.includes('any') ? ['any'] : [...values]
}

function applyAppOverride(editor: AppOverrideEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setMembers(entry, 'from', normalizeValues(editor.from))
  setMembers(entry, 'source', normalizeValues(editor.source))
  setMembers(entry, 'to', normalizeValues(editor.to))
  setMembers(entry, 'destination', normalizeValues(editor.destination))
  setMembers(entry, 'tag', editor.tags)
  setLeaf(entry, 'description', editor.description.trim())
  setLeaf(entry, 'group-tag', editor.groupTag.trim())
  setLeaf(entry, 'protocol', editor.protocol)
  setLeaf(entry, 'port', editor.port.trim())
  setLeaf(entry, 'application', editor.application.trim())
  setBool(entry, 'disabled', editor.disabled)
  setBool(entry, 'negate-source', editor.negateSource)
  setBool(entry, 'negate-destination', editor.negateDestination)
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9._-]{1,63}$/.test(value)
}

function validPortList(value: string): boolean {
  if (!value.trim()) return false
  for (const part of value.split(',').map((item) => item.trim())) {
    const match = /^(\d+)(?:-(\d+))?$/.exec(part)
    if (!match) return false
    const start = Number(match[1])
    const end = match[2] ? Number(match[2]) : start
    if (start < 0 || start > 65535 || end < 0 || end > 65535 || start > end) return false
  }
  return true
}

function uniqSorted(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))].sort((left, right) =>
    left.localeCompare(right, undefined, { numeric: true })
  )
}

function summarize(values: string[]): string {
  return values.includes('any') ? 'any' : values.join(', ')
}

export function ApplicationOverridePage(): JSX.Element {
  const { offline, language, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const rulesBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/rulebase/application-override/rules`
  const steps: PathStep[] = useMemo(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'rulebase' },
      { key: 'application-override' },
      { key: 'rules' }
    ],
    [vsysName]
  )

  const [entries, setEntries] = useState<AppOverrideRow[]>([])
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<AppOverrideEditor | null>(null)
  const [tab, setTab] = useState<TabKey>('general')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => {
    setReloadKey((value) => value + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const base = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']`
        const vsysLeaf = (leaf: string): PathStep[] => [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'vsys' },
          { key: 'entry', name: vsysName },
          { key: leaf }
        ]
        const safeTree = async (xpath: string, pathSteps: PathStep[]): Promise<XmlElement | null> => {
          try {
            const response = await window.pa.executeRawApi({ action: 'get', xpath })
            if (!response.ok) return null
            return parseConfigResponse(response.data.raw, pathSteps)
          } catch {
            return null
          }
        }
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' }
          throw failure
        }
        const [rulesResult, zoneTree, addressTree, addressGroupTree, applicationTree, tagTree, sharedTagTree] =
          await Promise.all([
            unwrap(window.pa.executeRawApi({ action: 'get', xpath: rulesBase })).catch(emptyIfMissing),
            safeTree(`${base}/zone`, vsysLeaf('zone')),
            safeTree(`${base}/address`, vsysLeaf('address')),
            safeTree(`${base}/address-group`, vsysLeaf('address-group')),
            safeTree(`${base}/application`, vsysLeaf('application')),
            safeTree(`${base}/tag`, vsysLeaf('tag')),
            safeTree('/config/shared/tag', [{ key: 'shared' }, { key: 'tag' }])
          ])
        if (cancelled) return
        const node = parseConfigResponse(rulesResult.raw, steps)
        setEntries(
          (node?.children ?? [])
            .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((entry, index) => readAppOverride(entry, index + 1))
        )
        const entryNames = (tree: XmlElement | null): string[] =>
          (tree?.children ?? [])
            .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((child) => child.attributes.name ?? '')
        setOptions({
          zone: uniqSorted(['any', ...entryNames(zoneTree)]),
          address: uniqSorted(['any', ...entryNames(addressTree), ...entryNames(addressGroupTree)]),
          application: uniqSorted([...COMMON_APPLICATIONS, ...entryNames(applicationTree)]),
          tag: uniqSorted([...entryNames(tagTree), ...entryNames(sharedTagTree)])
        })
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
  }, [reloadKey, rulesBase, steps, vsysName])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return entries
    return entries.filter((row) =>
      [
        row.name,
        row.description,
        row.groupTag,
        row.tags.join(' '),
        row.from.join(' '),
        row.source.join(' '),
        row.to.join(' '),
        row.destination.join(' '),
        row.protocol,
        row.port,
        row.application
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [entries, query])

  const openCreate = (): void => {
    if (offline) return
    setEditor({
      ...EMPTY_EDITOR,
      tags: [],
      from: ['any'],
      source: ['any'],
      to: ['any'],
      destination: ['any']
    })
    setTab('general')
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: AppOverrideRow): void => {
    if (offline) return
    setEditor(toEditor(row))
    setTab('general')
    setFormError('')
    setDirty(false)
  }

  const openClone = (row: AppOverrideRow): void => {
    if (offline) return
    setEditor({
      ...toEditor(row),
      isNew: true,
      originalName: '',
      name: uniqueCopyName(row.name, entries.map((item) => item.name), 63),
      entry: null
    })
    setTab('general')
    setFormError('')
    setDirty(false)
  }

  const updateEditor = (patch: Partial<AppOverrideEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setDirty(true)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (dirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this application override will be lost on close.'
          : '当前应用程序替代的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter an application override name.' : '请输入应用程序替代名称。')
      return
    }
    if (!validName(name)) {
      setFormError(
        isEnglish
          ? 'Name may contain up to 63 letters, numbers, dots, underscores or hyphens.'
          : '名称最多 63 个字符，仅支持字母、数字、点、下划线和短横线。'
      )
      return
    }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'An application override with this name already exists.' : '已存在同名应用程序替代。')
      return
    }
    if (editor.from.length === 0 || editor.to.length === 0 || editor.source.length === 0 || editor.destination.length === 0) {
      setFormError(
        isEnglish
          ? 'Source/Destination Zone and Address need at least one value.'
          : '源/目的区域和地址至少需要一个值。'
      )
      return
    }
    if (editor.protocol !== 'tcp' && editor.protocol !== 'udp') {
      setFormError(isEnglish ? 'Protocol must be TCP or UDP.' : '协议必须是 TCP 或 UDP。')
      return
    }
    if (!validPortList(editor.port)) {
      setFormError(
        isEnglish
          ? 'Port must be 0–65535, single values, ranges or comma-separated values.'
          : '端口必须是 0–65535 的单个值、范围或逗号分隔列表。'
      )
      return
    }
    if (!editor.application.trim()) {
      setFormError(isEnglish ? 'Enter the application to override.' : '请输入要替代的应用程序。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyAppOverride(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: rulesBase, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${rulesBase}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `Application override “${name}” created (not yet committed).`
            : `已创建应用程序替代“${name}”（尚未提交）。`
          : isEnglish
            ? `Application override “${name}” saved (not yet committed).`
            : `已保存应用程序替代“${name}”（尚未提交）。`,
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

  const toggleRule = async (row: AppOverrideRow): Promise<void> => {
    if (offline) return
    const nextDisabled = !row.disabled
    try {
      const entry = cloneElement(row.entry)
      setBool(entry, 'disabled', nextDisabled)
      await unwrap(
        window.pa.executeRawApi({
          action: 'edit',
          xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`,
          element: serializeElement(entry)
        })
      )
      notify(
        nextDisabled
          ? isEnglish
            ? `Application override “${row.name}” disabled (not yet committed).`
            : `已停用应用程序替代“${row.name}”（尚未提交）。`
          : isEnglish
            ? `Application override “${row.name}” enabled (not yet committed).`
            : `已启用应用程序替代“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Operation failed: ' : '操作失败：'}${messageOf(toggleError)}`, 'error')
    }
  }

  const moveRule = async (row: AppOverrideRow, direction: 'up' | 'down'): Promise<void> => {
    if (offline) return
    const currentIndex = entries.findIndex((item) => item.key === row.key)
    const target = entries[direction === 'up' ? currentIndex - 1 : currentIndex + 1]
    if (currentIndex < 0 || !target) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'move',
          xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`,
          where: direction === 'up' ? 'before' : 'after',
          dst: target.name
        })
      )
      notify(
        isEnglish
          ? `Moved application override “${row.name}” ${direction}.`
          : `已将应用程序替代“${row.name}”${direction === 'up' ? '上移' : '下移'}。`,
        'success'
      )
      reload()
    } catch (moveError) {
      notify(`${isEnglish ? 'Move failed: ' : '移动失败：'}${messageOf(moveError)}`, 'error')
    }
  }

  const removeRule = async (row: AppOverrideRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Application Override' : '删除应用程序替代',
      message: isEnglish
        ? `Delete application override “${row.name}”?`
        : `确定删除应用程序替代“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.', 'Rule order matters; check references before deleting.']
        : ['删除会写入候选配置，提交后生效。', '规则顺序会影响匹配结果，删除前请确认依赖。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${rulesBase}/entry[@name='${row.name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(
        isEnglish
          ? `Application override “${row.name}” deleted (not yet committed).`
          : `已删除应用程序替代“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'general', label: isEnglish ? 'General' : '常规' },
    { key: 'source', label: isEnglish ? 'Source' : '源' },
    { key: 'destination', label: isEnglish ? 'Destination' : '目的' },
    { key: 'protocol', label: isEnglish ? 'Protocol/Application' : '协议/应用程序' }
  ]

  return (
    <div className="page app-override-page">
      <PageHeader
        eyebrow={isEnglish ? 'Policies' : '策略'}
        title={isEnglish ? 'Application Override' : '应用程序替代'}
        description={
          isEnglish
            ? 'Override application identification for matching traffic. Changes are written to the candidate configuration.'
            : '为匹配的流量指定应用程序替代；修改写入候选配置，提交后生效。'
        }
        actions={
          <Button variant="primary" icon={<Plus size={17} />} onClick={openCreate} disabled={offline}>
            {isEnglish ? 'Add Rule' : '添加规则'}
          </Button>
        }
      />
      {offline ? (
        <Notice tone="warning">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：应用程序替代编辑已禁用。'}</Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load application overrides: ' : '应用程序替代读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}
      <section className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search application overrides...' : '搜索应用程序替代...'}
          />
          <div className="toolbar-meta">
            <Badge tone="blue">{isEnglish ? `${rows.length} rules` : `${rows.length} 条规则`}</Badge>
            <Button variant="ghost" icon={<RefreshCw size={15} />} onClick={reload} disabled={loading}>
              {isEnglish ? 'Reload' : '刷新'}
            </Button>
          </div>
        </div>
        {loading && entries.length === 0 ? (
          <SkeletonRows rows={6} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Layers size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching application overrides'
                  : '没有匹配的应用程序替代'
                : isEnglish
                  ? 'No application overrides yet'
                  : '还没有应用程序替代规则'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a rule to override application identification with a custom protocol and port.'
                  : '创建规则，以自定义协议和端口替代应用识别结果。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>{isEnglish ? 'Clear search' : '清除搜索'}</Button>
              ) : (
                <Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline}>
                  {isEnglish ? 'Add Rule' : '添加规则'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table app-override-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{isEnglish ? 'Name' : '名称'}</th>
                  <th>{isEnglish ? 'Source' : '源'}</th>
                  <th>{isEnglish ? 'Destination' : '目的'}</th>
                  <th>{isEnglish ? 'Protocol / Port' : '协议 / 端口'}</th>
                  <th>{isEnglish ? 'Application' : '应用程序'}</th>
                  <th>{isEnglish ? 'Status' : '状态'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const position = entries.findIndex((item) => item.key === row.key)
                  const first = position === 0
                  const last = position === entries.length - 1
                  return (
                    <tr key={row.key}>
                      <td>{index + 1}</td>
                      <td>
                        <button type="button" className="text-link app-override-name-link" onClick={() => openEdit(row)}>
                          {row.name}
                        </button>
                        {row.description ? <div className="app-override-cell-note">{row.description}</div> : null}
                      </td>
                      <td>
                        <div>Zone: {summarize(row.from)}</div>
                        <div className="app-override-cell-note">{summarize(row.source)}{row.negateSource ? (isEnglish ? ' (negated)' : '（取反）') : ''}</div>
                      </td>
                      <td>
                        <div>Zone: {summarize(row.to)}</div>
                        <div className="app-override-cell-note">{summarize(row.destination)}{row.negateDestination ? (isEnglish ? ' (negated)' : '（取反）') : ''}</div>
                      </td>
                      <td>{row.protocol.toUpperCase()} / {row.port}</td>
                      <td>{row.application}</td>
                      <td>
                        <Badge tone={row.disabled ? 'neutral' : 'green'}>
                          {row.disabled ? (isEnglish ? 'Disabled' : '已停用') : isEnglish ? 'Enabled' : '已启用'}
                        </Badge>
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`} onClick={() => openEdit(row)} disabled={offline}>
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Clone ${row.name}` : `克隆 ${row.name}`} onClick={() => openClone(row)} disabled={offline}>
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label={row.disabled ? (isEnglish ? `Enable ${row.name}` : `启用 ${row.name}`) : isEnglish ? `Disable ${row.name}` : `停用 ${row.name}`}
                            onClick={() => void toggleRule(row)}
                            disabled={offline}
                          >
                            {row.disabled ? <CircleCheck size={15} /> : <CircleSlash size={15} />}
                          </IconButton>
                          <IconButton label={isEnglish ? `Move ${row.name} up` : `上移 ${row.name}`} onClick={() => void moveRule(row, 'up')} disabled={offline || first}>
                            <ArrowUp size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Move ${row.name} down` : `下移 ${row.name}`} onClick={() => void moveRule(row, 'down')} disabled={offline || last}>
                            <ArrowDown size={15} />
                          </IconButton>
                          <IconButton label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`} tone="danger" onClick={() => void removeRule(row)} disabled={offline}>
                            <Trash2 size={16} />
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
              ? isEnglish
                ? 'New Application Override Rule'
                : '新建应用程序替代规则'
              : isEnglish
                ? 'Edit Application Override Rule'
                : '编辑应用程序替代规则'
            : ''
        }
        eyebrow={isEnglish ? 'Policies > Application Override' : '策略 > 应用程序替代'}
        description={
          editor
            ? isEnglish
              ? 'The candidate configuration is updated; commit separately.'
              : '保存后写入候选配置，需另行提交。'
            : undefined
        }
        width={740}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <div className="interface-editor-footer">
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button variant="primary" loading={saving} disabled={saving || offline} onClick={() => void save()}>
                {isEnglish ? 'Save Rule' : '保存规则'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="app-override-editor">
            <div className="app-override-tabs" role="tablist" aria-label={isEnglish ? 'Application override rule tabs' : '应用程序替代规则页签'}>
              {tabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  className={`app-override-tab ${tab === item.key ? 'is-active' : ''}`}
                  onClick={() => setTab(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <div className="form-stack app-override-form">
              {tab === 'general' ? (
                <>
                  <Field label={isEnglish ? 'Name' : '名称'} hint={isEnglish ? 'Unique name; cannot be renamed after creation.' : '名称唯一，创建后不可修改。'} required>
                    <TextInput
                      value={editor.name}
                      disabled={!editor.isNew || saving}
                      maxLength={63}
                      spellCheck={false}
                      autoComplete="off"
                      placeholder={isEnglish ? 'e.g. dns-override' : '例如 dns-override'}
                      onChange={(event) => updateEditor({ name: event.target.value })}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Description' : '描述'}>
                    <Textarea
                      value={editor.description}
                      rows={2}
                      maxLength={1024}
                      disabled={saving}
                      onChange={(event) => updateEditor({ description: event.target.value })}
                    />
                  </Field>
                  <Field label={isEnglish ? 'Tags' : '标记'}>
                    <MultiSelect
                      value={editor.tags}
                      onChange={(tags) => updateEditor({ tags })}
                      options={options.tag}
                      allowCustom
                      placeholder={isEnglish ? 'Select or type tags...' : '选择或输入标记...'}
                      disabled={saving}
                    />
                  </Field>
                  <Field
                    label={isEnglish ? 'Group Rules By Tag' : '按标记分组规则'}
                    hint={isEnglish ? 'Optional group tag shown in the rule list.' : '可选的规则分组标记，会显示在规则列表中。'}
                  >
                    <TextInput
                      value={editor.groupTag}
                      maxLength={63}
                      spellCheck={false}
                      disabled={saving}
                      onChange={(event) => updateEditor({ groupTag: event.target.value })}
                    />
                  </Field>
                  <Checkbox
                    label={isEnglish ? 'Disable this rule' : '停用此策略'}
                    checked={editor.disabled}
                    disabled={saving}
                    onChange={(event) => updateEditor({ disabled: event.target.checked })}
                  />
                </>
              ) : null}

              {tab === 'source' ? (
                <>
                  <Field
                    label={isEnglish ? 'Source Zone' : '源区域'}
                    hint={isEnglish ? 'Choose “any” to match all source zones.' : '选择“any”匹配所有源区域。'}
                  >
                    <MultiSelect
                      value={editor.from}
                      onChange={(from) => updateEditor({ from })}
                      options={options.zone}
                      placeholder={isEnglish ? 'Select zones or any' : '选择区域或 any'}
                      disabled={saving}
                    />
                  </Field>
                  <Field
                    label={isEnglish ? 'Source Address' : '源地址'}
                    hint={isEnglish ? 'Addresses, address groups, EDLs or any.' : '地址、地址组、外部动态列表或 any。'}
                  >
                    <MultiSelect
                      value={editor.source}
                      onChange={(source) => updateEditor({ source })}
                      options={options.address}
                      allowCustom
                      placeholder={isEnglish ? 'Select or type addresses...' : '选择或输入地址...'}
                      disabled={saving}
                    />
                  </Field>
                  <Checkbox
                    label={isEnglish ? 'Negate Source Address' : '源地址取反'}
                    checked={editor.negateSource}
                    disabled={saving}
                    onChange={(event) => updateEditor({ negateSource: event.target.checked })}
                  />
                </>
              ) : null}

              {tab === 'destination' ? (
                <>
                  <Field
                    label={isEnglish ? 'Destination Zone' : '目的区域'}
                    hint={isEnglish ? 'Choose “any” to match all destination zones.' : '选择“any”匹配所有目的区域。'}
                  >
                    <MultiSelect
                      value={editor.to}
                      onChange={(to) => updateEditor({ to })}
                      options={options.zone}
                      placeholder={isEnglish ? 'Select zones or any' : '选择区域或 any'}
                      disabled={saving}
                    />
                  </Field>
                  <Field
                    label={isEnglish ? 'Destination Address' : '目的地址'}
                    hint={isEnglish ? 'Addresses, address groups, EDLs or any.' : '地址、地址组、外部动态列表或 any。'}
                  >
                    <MultiSelect
                      value={editor.destination}
                      onChange={(destination) => updateEditor({ destination })}
                      options={options.address}
                      allowCustom
                      placeholder={isEnglish ? 'Select or type addresses...' : '选择或输入地址...'}
                      disabled={saving}
                    />
                  </Field>
                  <Checkbox
                    label={isEnglish ? 'Negate Destination Address' : '目的地址取反'}
                    checked={editor.negateDestination}
                    disabled={saving}
                    onChange={(event) => updateEditor({ negateDestination: event.target.checked })}
                  />
                </>
              ) : null}

              {tab === 'protocol' ? (
                <>
                  <Field label={isEnglish ? 'Protocol' : '协议'}>
                    <SelectInput
                      value={editor.protocol}
                      disabled={saving}
                      onChange={(event) => updateEditor({ protocol: event.target.value })}
                    >
                      <option value="tcp">TCP</option>
                      <option value="udp">UDP</option>
                    </SelectInput>
                  </Field>
                  <Field
                    label={isEnglish ? 'Port' : '端口'}
                    hint={
                      isEnglish
                        ? 'Valid values 0–65535: single ports, ranges (80-100) or comma-separated values (80,90-100).'
                        : '有效值 0–65535：单个端口、范围（80-100）或逗号分隔的多个值（80,90-100）。'
                    }
                    required
                  >
                    <TextInput
                      value={editor.port}
                      placeholder="80,90-100"
                      spellCheck={false}
                      disabled={saving}
                      onChange={(event) => updateEditor({ port: event.target.value })}
                    />
                  </Field>
                  <Field
                    label={isEnglish ? 'Application' : '应用程序'}
                    hint={
                      isEnglish
                        ? 'Single application name, predefined or custom.'
                        : '单个应用程序名称，可为预定义或自定义应用。'
                    }
                    required
                  >
                    <TextInput
                      value={editor.application}
                      list="app-override-app-options"
                      placeholder={isEnglish ? 'Application name' : '应用程序名称'}
                      spellCheck={false}
                      disabled={saving}
                      onChange={(event) => updateEditor({ application: event.target.value })}
                    />
                    <datalist id="app-override-app-options">
                      {options.application.map((name) => (
                        <option key={name} value={name} />
                      ))}
                    </datalist>
                  </Field>
                </>
              ) : null}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
