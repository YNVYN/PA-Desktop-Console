import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, FileDown, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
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
import { downloadTextFile } from '../lib/format'
import {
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
import './SshServiceProfilesPage.css'

type SshProfileKind = 'mgmt' | 'ha'

const DEVICE_NAME = 'localhost.localdomain'
const DEVICE_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'deviceconfig' },
  { key: 'system' },
  { key: 'ssh' },
  { key: 'profiles' }
]
const MGMT_STEPS: PathStep[] = [...DEVICE_STEPS, { key: 'mgmt-profiles' }, { key: 'server-profiles' }]
const HA_STEPS: PathStep[] = [...DEVICE_STEPS, { key: 'ha-profiles' }]
const BASE: Record<SshProfileKind, string> = {
  mgmt: `/config/devices/entry[@name='${DEVICE_NAME}']/deviceconfig/system/ssh/profiles/mgmt-profiles/server-profiles`,
  ha: `/config/devices/entry[@name='${DEVICE_NAME}']/deviceconfig/system/ssh/profiles/ha-profiles`
}
const STEPS: Record<SshProfileKind, PathStep[]> = { mgmt: MGMT_STEPS, ha: HA_STEPS }

const CIPHERS = [
  'aes128-cbc',
  'aes192-cbc',
  'aes256-cbc',
  'aes128-ctr',
  'aes192-ctr',
  'aes256-ctr',
  'aes128-gcm',
  'aes256-gcm'
]
const MACS = ['hmac-sha1', 'hmac-sha2-256', 'hmac-sha2-512']
const KEXS = [
  'diffie-hellman-group14-sha1',
  'ecdh-sha2-nistp256',
  'ecdh-sha2-nistp384',
  'ecdh-sha2-nistp521'
]
const HOSTKEYS = ['ECDSA:256', 'ECDSA:384', 'ECDSA:521', 'RSA:2048', 'RSA:3072', 'RSA:4096', 'all']
const DATA_VALUES = ['default', '10', '50', '100', '250', '500', '1000', '2000', '4000']
const INTERVAL_VALUES = ['default', '10', '60', '300', '600', '1800', '3600']
const PACKETS_VALUES = ['default', '12', '16', '20', '24', '27']

interface SshProfileData {
  ciphers: string[]
  macs: string[]
  kexs: string[]
  hostkey: string
  data: string
  interval: string
  packets: string
}

interface SshProfileRow {
  key: string
  name: string
  kind: SshProfileKind
  entry: XmlElement
  data: SshProfileData
}

interface SshEditor extends SshProfileData {
  isNew: boolean
  originalName: string
  name: string
  kind: SshProfileKind
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function readMembers(entry: XmlElement, tag: string): string[] {
  return (childOf(entry, tag)?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readHostkey(entry: XmlElement): string {
  const keyType = childOf(childOf(entry, 'default-hostkey'), 'key-type')
  if (!keyType) return ''
  const all = childOf(keyType, 'all')
  if (all) return 'all'
  const ecdsa = childOf(keyType, 'ECDSA')
  if (ecdsa) return `ECDSA:${ecdsa.text?.trim() || '256'}`
  const rsa = childOf(keyType, 'RSA')
  if (rsa) return `RSA:${rsa.text?.trim() || '2048'}`
  return ''
}

function readSshData(entry: XmlElement): SshProfileData {
  const rekey = childOf(entry, 'session-rekey')
  return {
    ciphers: readMembers(entry, 'ciphers'),
    macs: readMembers(entry, 'mac'),
    kexs: readMembers(entry, 'kex'),
    hostkey: readHostkey(entry),
    data: textOf(rekey, 'data') || 'default',
    interval: textOf(rekey, 'interval') || 'default',
    packets: textOf(rekey, 'packets') || 'default'
  }
}

function emptyEditor(kind: SshProfileKind): SshEditor {
  return {
    isNew: true,
    originalName: '',
    name: '',
    kind,
    ciphers: [],
    macs: [],
    kexs: [],
    hostkey: '',
    data: 'default',
    interval: 'default',
    packets: 'default',
    entry: null
  }
}

function containerFrom(
  previous: XmlElement | null | undefined,
  tag: string,
  knownTags: string[]
): XmlElement {
  const node = previous ? cloneElement(previous) : emptyElement(tag)
  node.children = node.children.filter((child) => !knownTags.includes(child.tag))
  node.text = ''
  return node
}

function setMembers(parent: XmlElement, tag: string, values: string[]): void {
  const previous = childOf(parent, tag)
  parent.children = parent.children.filter((child) => child.tag !== tag)
  if (values.length === 0) return
  const node = containerFrom(previous, tag, ['member'])
  for (const value of [...new Set(values)]) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  parent.children.push(node)
}

function applySsh(editor: SshEditor): XmlElement {
  const name = editor.name.trim()
  const entry = editor.entry ? cloneElement(editor.entry) : emptyElement('entry', { name })
  entry.attributes = { ...entry.attributes, name }

  setMembers(entry, 'ciphers', editor.ciphers)
  setMembers(entry, 'mac', editor.macs)
  setMembers(entry, 'kex', editor.kexs)

  const previousHostkey = childOf(entry, 'default-hostkey')
  entry.children = entry.children.filter((child) => child.tag !== 'default-hostkey')
  if (editor.hostkey) {
    const hostkey = containerFrom(previousHostkey, 'default-hostkey', ['key-type'])
    const keyType = emptyElement('key-type')
    if (editor.hostkey === 'all') {
      keyType.children.push(emptyElement('all'))
    } else {
      const [type, size] = editor.hostkey.split(':')
      const value = emptyElement(type === 'ECDSA' ? 'ECDSA' : 'RSA')
      value.text = size || (type === 'ECDSA' ? '256' : '2048')
      keyType.children.push(value)
    }
    hostkey.children.push(keyType)
    entry.children.push(hostkey)
  }

  const previousRekey = childOf(entry, 'session-rekey')
  entry.children = entry.children.filter((child) => child.tag !== 'session-rekey')
  const rekey = containerFrom(previousRekey, 'session-rekey', ['data', 'interval', 'packets'])
  for (const [tag, value] of [
    ['data', editor.data],
    ['interval', editor.interval],
    ['packets', editor.packets]
  ] as const) {
    const node = emptyElement(tag)
    node.text = value || 'default'
    rekey.children.push(node)
  }
  entry.children.push(rekey)
  return entry
}

function validateSsh(editor: SshEditor, isEnglish: boolean, allNames: string[], totalCount: number): string {
  const name = editor.name.trim()
  if (!name) return isEnglish ? 'Name is required.' : '名称为必填项。'
  if (name.length > 31) return isEnglish ? 'Name must be at most 31 characters.' : '名称最多 31 个字符。'
  if (!/^[a-zA-Z][0-9a-zA-Z._-]*$/.test(name)) {
    return isEnglish
      ? 'Name must begin with a letter and may contain letters, digits, dots, underscores, or hyphens.'
      : '名称必须以字母开头，只能包含字母、数字、点、下划线或连字符。'
  }
  if (allNames.some((existing) => existing === name && (editor.isNew || name !== editor.originalName))) {
    return isEnglish
      ? `An SSH service profile named “${name}” already exists.`
      : `已存在名为“${name}”的 SSH 服务配置文件。`
  }
  if (editor.isNew && totalCount >= 4) {
    return isEnglish
      ? 'At most four SSH service profiles are allowed.'
      : '最多允许 4 个 SSH 服务配置文件。'
  }
  for (const [label, values] of [
    ['Ciphers', editor.ciphers],
    ['MAC', editor.macs],
    ['KEX', editor.kexs]
  ] as Array<[string, string[]]>) {
    if (new Set(values).size !== values.length) {
      return isEnglish
        ? `${label} contains duplicate values.`
        : `${label} 中存在重复值。`
    }
  }
  return ''
}

function hostkeyLabel(value: string, isEnglish: boolean): string {
  if (!value) return isEnglish ? 'None' : '无'
  if (value === 'all') return 'all'
  return value.replace(':', ' ')
}

function selectOptions(options: string[], current: string): string[] {
  return [...new Set([...options, ...(current ? [current] : [])])]
}

function isNamedEntry(child: XmlElement): child is XmlElement {
  return child.tag === 'entry' && Boolean(child.attributes.name)
}

function sectionTitle(kind: SshProfileKind, isEnglish: boolean): string {
  return kind === 'mgmt'
    ? isEnglish
      ? 'Management - Server Profiles'
      : '管理 - 服务器配置文件'
    : isEnglish
      ? 'HA Profiles'
      : 'HA 配置文件'
}

function EnumListEditor({
  title,
  values,
  options,
  onChange,
  isEnglish
}: {
  title: string
  values: string[]
  options: string[]
  onChange: (values: string[]) => void
  isEnglish: boolean
}): JSX.Element {
  const [selected, setSelected] = useState<number[]>([])
  const available = options.filter((option) => !values.includes(option))
  const allSelected = values.length > 0 && selected.length === values.length
  const toggle = (index: number, checked: boolean): void =>
    setSelected((current) =>
      checked ? [...new Set([...current, index])] : current.filter((item) => item !== index)
    )
  const add = (): void => {
    const next = available[0] ?? options[0]
    if (!next) return
    onChange([...values, next])
  }
  const remove = (): void => {
    if (selected.length === 0) return
    onChange(values.filter((_, index) => !selected.includes(index)))
    setSelected([])
  }
  const move = (direction: -1 | 1): void => {
    if (selected.length === 0) return
    const next = [...values]
    const nextSelected = new Set(selected)
    const indexes = [...selected].sort((left, right) =>
      direction < 0 ? left - right : right - left
    )
    for (const index of indexes) {
      const target = index + direction
      if (target < 0 || target >= next.length || nextSelected.has(target)) continue
      ;[next[index], next[target]] = [next[target], next[index]]
      nextSelected.delete(index)
      nextSelected.add(target)
    }
    onChange(next)
    setSelected([...nextSelected].sort((left, right) => left - right))
  }

  return (
    <div className="ssh-enum">
      <div className="ssh-enum-head">
        <h4>{title}</h4>
        <span className="muted">
          {isEnglish ? `${values.length} configured` : `已配置 ${values.length} 项`}
        </span>
      </div>
      {values.length === 0 ? (
        <div className="ssh-enum-empty">
          {isEnglish ? 'No values configured.' : '尚未配置值。'}
        </div>
      ) : (
        <div className="ssh-enum-rows">
          {values.map((value, index) => (
            <div className="ssh-enum-row" key={`${value}-${index}`}>
              <Checkbox
                checked={selected.includes(index)}
                onChange={(event) => toggle(index, event.target.checked)}
                aria-label={`${title} ${value}`}
              />
              <SelectInput
                value={value}
                aria-label={`${title} ${index + 1}`}
                onChange={(event) =>
                  onChange(
                    values.map((item, itemIndex) =>
                      itemIndex === index ? event.target.value : item
                    )
                  )
                }
              >
                {[...new Set([...options, ...(value ? [value] : [])])].map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </SelectInput>
            </div>
          ))}
        </div>
      )}
      <div className="ssh-enum-toolbar">
        <Checkbox
          checked={allSelected}
          disabled={values.length === 0}
          label={isEnglish ? 'Select all' : '全选'}
          onChange={(event) =>
            setSelected(event.target.checked ? values.map((_, index) => index) : [])
          }
        />
        <div className="ssh-enum-buttons">
          <Button
            size="sm"
            variant="secondary"
            icon={<Plus size={13} />}
            onClick={add}
            disabled={available.length === 0}
          >
            {isEnglish ? 'Add' : '添加'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon={<Trash2 size={13} />}
            onClick={remove}
            disabled={selected.length === 0}
          >
            {isEnglish ? 'Delete' : '删除'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon={<ArrowUp size={13} />}
            onClick={() => move(-1)}
            disabled={selected.length === 0}
          >
            {isEnglish ? 'Move Up' : '上移'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon={<ArrowDown size={13} />}
            onClick={() => move(1)}
            disabled={selected.length === 0}
          >
            {isEnglish ? 'Move Down' : '下移'}
          </Button>
        </div>
      </div>
    </div>
  )
}

export function SshServiceProfilesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<Record<SshProfileKind, XmlElement[]>>({ mgmt: [], ha: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Record<SshProfileKind, string[]>>({ mgmt: [], ha: [] })
  const [editor, setEditor] = useState<SshEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const emptyIfMissing = (failure: unknown): { raw: string } => {
          if (isMissingNodeError(failure)) return { raw: '' }
          throw failure
        }
        const [mgmtResult, haResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE.mgmt })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE.ha })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const parseEntries = (raw: string, kind: SshProfileKind): XmlElement[] =>
          (parseConfigResponse(raw, STEPS[kind])?.children ?? []).filter(isNamedEntry)
        setEntries({
          mgmt: parseEntries(mgmtResult.raw, 'mgmt'),
          ha: parseEntries(haResult.raw, 'ha')
        })
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setEntries({ mgmt: [], ha: [] })
        else {
          setError(messageOf(loadError))
          setEntries({ mgmt: [], ha: [] })
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const rowsByKind = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const make = (kind: SshProfileKind): SshProfileRow[] =>
      [...entries[kind]]
        .sort((left, right) =>
          (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, {
            numeric: true
          })
        )
        .map((entry) => {
          const name = entry.attributes.name ?? ''
          return { key: name, name, kind, entry, data: readSshData(entry) }
        })
        .filter(
          (row) =>
            !needle ||
            [
              row.name,
              row.data.ciphers.join(' '),
              row.data.macs.join(' '),
              row.data.kexs.join(' '),
              row.data.hostkey
            ]
              .join(' ')
              .toLowerCase()
              .includes(needle)
        )
    return { mgmt: make('mgmt'), ha: make('ha') }
  }, [entries, query])

  const selectedEntries = (kind: SshProfileKind): XmlElement[] =>
    entries[kind].filter((entry) => selected[kind].includes(entry.attributes.name ?? ''))

  const setAllSelected = (kind: SshProfileKind, checked: boolean): void => {
    const visible = rowsByKind[kind].map((row) => row.key)
    setSelected((current) => ({
      ...current,
      [kind]: checked
        ? [...new Set([...current[kind], ...visible])]
        : current[kind].filter((key) => !visible.includes(key))
    }))
  }

  const setRowSelected = (kind: SshProfileKind, key: string, checked: boolean): void => {
    setSelected((current) => ({
      ...current,
      [kind]: checked
        ? [...new Set([...current[kind], key])]
        : current[kind].filter((item) => item !== key)
    }))
  }

  const openCreate = (kind: SshProfileKind): void => {
    if (offline) return
    setEditor(emptyEditor(kind))
    setFormError('')
  }

  const openEdit = (row: SshProfileRow): void => {
    setEditor({
      ...row.data,
      isNew: false,
      originalName: row.name,
      name: row.name,
      kind: row.kind,
      entry: cloneElement(row.entry)
    })
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }

  const updateEditor = (patch: Partial<SshEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const validationError = validateSsh(
      editor,
      isEnglish,
      entries[editor.kind].map((entry) => entry.attributes.name ?? ''),
      entries[editor.kind].length
    )
    if (validationError) {
      setFormError(validationError)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applySsh(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: BASE[editor.kind], element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${BASE[editor.kind]}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `SSH service profile “${editor.name.trim()}” created (not yet committed).`
            : `已创建 SSH 服务配置文件“${editor.name.trim()}”（尚未提交）。`
          : isEnglish
            ? `SSH service profile “${editor.name.trim()}” saved (not yet committed).`
            : `已保存 SSH 服务配置文件“${editor.name.trim()}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setSelected((current) => ({ ...current, [editor.kind]: [] }))
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const deleteSelected = async (kind: SshProfileKind): Promise<void> => {
    if (offline) return
    const targets = selectedEntries(kind)
    if (targets.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete SSH Service Profile' : '删除 SSH 服务配置文件',
      message:
        targets.length === 1
          ? isEnglish
            ? `Delete SSH service profile “${targets[0].attributes.name}”?`
            : `确定删除 SSH 服务配置文件“${targets[0].attributes.name}”吗？`
          : isEnglish
            ? `Delete ${targets.length} selected SSH service profiles?`
            : `确定删除选中的 ${targets.length} 个 SSH 服务配置文件吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of targets) {
        await unwrap(
          window.pa.executeRawApi({
            action: 'delete',
            xpath: `${BASE[kind]}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']`
          })
        )
      }
      notify(
        isEnglish
          ? 'SSH service profile deleted (not yet committed).'
          : '已删除 SSH 服务配置文件（尚未提交）。',
        'success'
      )
      setSelected((current) => ({ ...current, [kind]: [] }))
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const deleteRow = async (kind: SshProfileKind, entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete SSH Service Profile' : '删除 SSH 服务配置文件',
      message: isEnglish
        ? `Delete SSH service profile “${name}”?`
        : `确定删除 SSH 服务配置文件“${name}”吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${BASE[kind]}/entry[@name='${name.replace(/'/g, '&apos;')}']`
        })
      )
      notify(
        isEnglish
          ? 'SSH service profile deleted (not yet committed).'
          : '已删除 SSH 服务配置文件（尚未提交）。',
        'success'
      )
      setSelected((current) => ({
        ...current,
        [kind]: current[kind].filter((key) => key !== name)
      }))
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (kind: SshProfileKind): void => {
    const header = ['Name', 'Cipher', 'MAC', 'KEX', 'Hostkey', 'Data (MB)', 'Interval (sec)', 'Packets']
    const lines = rowsByKind[kind].map((row) =>
      [
        row.name,
        row.data.ciphers.join(' '),
        row.data.macs.join(' '),
        row.data.kexs.join(' '),
        hostkeyLabel(row.data.hostkey, isEnglish),
        row.data.data,
        row.data.interval,
        row.data.packets
      ]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    downloadTextFile(
      `${kind === 'mgmt' ? 'management' : 'ha'}-ssh-service-profiles.csv`,
      [header.join(','), ...lines].join('\r\n'),
      'text/csv;charset=utf-8'
    )
  }

  const hostkeyOptions = HOSTKEYS.map((value) => ({
    value,
    label: hostkeyLabel(value, isEnglish)
  }))

  const renderSection = (kind: SshProfileKind): JSX.Element => {
    const rows = rowsByKind[kind]
    const selectedKeys = selected[kind]
    const allSelected =
      rows.length > 0 && rows.every((row) => selectedKeys.includes(row.key))
    const sectionLoading = loading && entries[kind].length === 0 && !error
    return (
      <section className="panel ssh-section" key={kind}>
        <div className="panel-toolbar">
          <div className="ssh-section-heading">
            <h2>{sectionTitle(kind, isEnglish)}</h2>
            <p>
              {isEnglish
                ? kind === 'mgmt'
                  ? 'SSH server profiles used for management access.'
                  : 'SSH server profiles used for High Availability.'
                : kind === 'mgmt'
                  ? '用于管理访问的 SSH 服务器配置文件。'
                  : '用于高可用性的 SSH 服务器配置文件。'}
            </p>
          </div>
          <div className="toolbar-meta">
            <span>{isEnglish ? `${rows.length} profile(s)` : `共 ${rows.length} 条`}</span>
            <Button
              size="sm"
              variant="ghost"
              icon={<FileDown size={14} />}
              onClick={() => exportCsv(kind)}
            >
              PDF/CSV
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon={<Plus size={15} />}
              onClick={() => openCreate(kind)}
              disabled={offline || loading || entries[kind].length >= 4}
            >
              {isEnglish ? 'Add' : '添加'}
            </Button>
          </div>
        </div>

        {sectionLoading ? (
          <SkeletonRows rows={3} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Plus size={26} />}
            title={
              query
                ? isEnglish
                  ? 'No matching SSH service profiles'
                  : '没有匹配的 SSH 服务配置文件'
                : isEnglish
                  ? 'No SSH service profiles'
                  : '尚无 SSH 服务配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Add a profile to control SSH ciphers, MACs, key exchange and session rekeying.'
                  : '添加配置文件以控制 SSH 加密算法、MAC、密钥交换与会话重新密钥。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>{isEnglish ? 'Clear search' : '清除搜索'}</Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={() => openCreate(kind)}
                  disabled={offline || loading}
                >
                  {isEnglish ? 'Add' : '添加'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="ssh-selection-bar">
              <span>
                {isEnglish ? `${selectedKeys.length} selected` : `已选择 ${selectedKeys.length} 项`}
              </span>
              <Button
                size="sm"
                variant="danger"
                icon={<Trash2 size={14} />}
                onClick={() => void deleteSelected(kind)}
                disabled={offline || selectedKeys.length === 0}
              >
                {isEnglish ? 'Delete' : '删除'}
              </Button>
            </div>
            <div className="table-wrap">
              <table className="data-table ssh-table">
                <thead>
                  <tr>
                    <th style={{ width: 42 }}>
                      <Checkbox
                        checked={allSelected}
                        onChange={(event) => setAllSelected(kind, event.target.checked)}
                        disabled={offline || loading}
                        aria-label={
                          isEnglish
                            ? `Select all ${sectionTitle(kind, isEnglish)}`
                            : `全选${sectionTitle(kind, isEnglish)}`
                        }
                      />
                    </th>
                    <th style={{ width: '12%' }}>{isEnglish ? 'Name' : '名称'}</th>
                    <th style={{ width: '18%' }}>{isEnglish ? 'Cipher' : '加密算法'}</th>
                    <th style={{ width: '13%' }}>MAC</th>
                    <th style={{ width: '16%' }}>KEX</th>
                    <th style={{ width: '10%' }}>{isEnglish ? 'Hostkey' : '主机密钥'}</th>
                    <th style={{ width: '8%' }}>{isEnglish ? 'Data (MB)' : '数据 (MB)'}</th>
                    <th style={{ width: '8%' }}>{isEnglish ? 'Interval (sec)' : '间隔 (秒)'}</th>
                    <th style={{ width: '7%' }}>{isEnglish ? 'Packets' : '数据包'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={`${kind}:${row.key}`}>
                      <td>
                        <Checkbox
                          checked={selectedKeys.includes(row.key)}
                          onChange={(event) => setRowSelected(kind, row.key, event.target.checked)}
                          disabled={offline || loading}
                          aria-label={isEnglish ? `Select ${row.name}` : `选择 ${row.name}`}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          onClick={() => openEdit(row)}
                          disabled={loading}
                        >
                          {row.name}
                        </button>
                      </td>
                      <td>{row.data.ciphers.join(', ') || '—'}</td>
                      <td>{row.data.macs.join(', ') || '—'}</td>
                      <td>{row.data.kexs.join(', ') || '—'}</td>
                      <td>{hostkeyLabel(row.data.hostkey, isEnglish)}</td>
                      <td>{row.data.data}</td>
                      <td>{row.data.interval}</td>
                      <td>{row.data.packets}</td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`}
                            onClick={() => openEdit(row)}
                            disabled={loading}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`}
                            tone="danger"
                            onClick={() => void deleteRow(kind, row.entry)}
                            disabled={offline || loading}
                          >
                            <Trash2 size={15} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    )
  }

  return (
    <div className="page ssh-profiles-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Certificate Management' : '设备 > 证书管理'}
        title={isEnglish ? 'SSH Service Profile' : 'SSH 服务配置文件'}
        description={
          isEnglish
            ? 'Configure SSH ciphers, MACs, key exchange algorithms, hostkeys and session rekeying.'
            : '配置 SSH 加密算法、MAC、密钥交换算法、主机密钥与会话重新密钥。'
        }
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
            onClick={reload}
            disabled={loading}
          >
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：SSH 服务配置文件编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load SSH service profiles: ' : 'SSH 服务配置文件读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel ssh-search-panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search SSH service profiles...' : '搜索 SSH 服务配置文件...'}
          />
          <div className="toolbar-meta">
            <span>
              {isEnglish
                ? `${rowsByKind.mgmt.length + rowsByKind.ha.length} profile(s)`
                : `共 ${rowsByKind.mgmt.length + rowsByKind.ha.length} 条`}
            </span>
          </div>
        </div>
      </section>

      {renderSection('mgmt')}
      {renderSection('ha')}

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? `Add ${sectionTitle(editor.kind, isEnglish)}`
                : `添加${sectionTitle(editor.kind, isEnglish)}`
              : isEnglish
                ? `Edit “${editor.name}”`
                : `编辑 SSH 服务配置文件“${editor.name}”`
            : ''
        }
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={920}
        onClose={closeEditor}
        footer={
          editor ? (
            <div className="ssh-footer">
              <Button variant="secondary" onClick={closeEditor} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                icon={<Plus size={15} />}
                loading={saving}
                disabled={saving || offline}
                onClick={() => void save()}
              >
                {isEnglish ? 'Save SSH Service Profile' : '保存 SSH 服务配置文件'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="ssh-editor">
            <section className="ssh-editor-section">
              <h3>{isEnglish ? 'Profile' : '配置文件'}</h3>
              <Field
                label={isEnglish ? 'Name' : '名称'}
                required
                hint={
                  isEnglish
                    ? 'Up to 31 characters; begins with a letter.'
                    : '最多 31 个字符；必须以字母开头。'
                }
              >
                <TextInput
                  value={editor.name}
                  disabled={!editor.isNew}
                  maxLength={31}
                  spellCheck={false}
                  autoComplete="off"
                  aria-label={isEnglish ? 'Name' : '名称'}
                  onChange={(event) => updateEditor({ name: event.target.value })}
                />
              </Field>
            </section>

            <section className="ssh-editor-section">
              <h3>{isEnglish ? 'Algorithms' : '算法'}</h3>
              <div className="ssh-enum-grid">
                <EnumListEditor
                  title={isEnglish ? 'Ciphers' : '加密算法'}
                  values={editor.ciphers}
                  options={CIPHERS}
                  onChange={(ciphers) => updateEditor({ ciphers })}
                  isEnglish={isEnglish}
                />
                <EnumListEditor
                  title="KEX"
                  values={editor.kexs}
                  options={KEXS}
                  onChange={(kexs) => updateEditor({ kexs })}
                  isEnglish={isEnglish}
                />
                <EnumListEditor
                  title="MAC"
                  values={editor.macs}
                  options={MACS}
                  onChange={(macs) => updateEditor({ macs })}
                  isEnglish={isEnglish}
                />
              </div>
            </section>

            <section className="ssh-editor-section">
              <h3>{isEnglish ? 'Hostkey and Session' : '主机密钥与会话'}</h3>
              <div className="form-grid-2">
                <Field label={isEnglish ? 'Hostkey' : '主机密钥'}>
                  <SelectInput
                    value={editor.hostkey}
                    aria-label={isEnglish ? 'Hostkey' : '主机密钥'}
                    onChange={(event) => updateEditor({ hostkey: event.target.value })}
                  >
                    <option value="">{isEnglish ? 'Select...' : '请选择...'}</option>
                    {hostkeyOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Data (MB)' : '数据 (MB)'}>
                  <SelectInput
                    value={editor.data}
                    aria-label={isEnglish ? 'Data (MB)' : '数据 (MB)'}
                    onChange={(event) => updateEditor({ data: event.target.value })}
                  >
                    {selectOptions(DATA_VALUES, editor.data).map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Interval (sec)' : '间隔 (秒)'}>
                  <SelectInput
                    value={editor.interval}
                    aria-label={isEnglish ? 'Interval (sec)' : '间隔 (秒)'}
                    onChange={(event) => updateEditor({ interval: event.target.value })}
                  >
                    {selectOptions(INTERVAL_VALUES, editor.interval).map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
                <Field label={isEnglish ? 'Packets' : '数据包'}>
                  <SelectInput
                    value={editor.packets}
                    aria-label={isEnglish ? 'Packets' : '数据包'}
                    onChange={(event) => updateEditor({ packets: event.target.value })}
                  >
                    {selectOptions(PACKETS_VALUES, editor.packets).map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
              </div>
            </section>

            {formError ? <Notice tone="danger">{formError}</Notice> : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
