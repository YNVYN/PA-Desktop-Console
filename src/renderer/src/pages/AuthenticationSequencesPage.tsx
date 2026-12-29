import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Copy,
  FileDown,
  Pencil,
  Plus,
  RefreshCw,
  Search,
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
  EmptyState,
  Field,
  IconButton,
  Modal,
  Notice,
  PageHeader,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './AuthenticationSequencesPage.css'

const BASE = '/config/shared/authentication-sequence'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'authentication-sequence' }]
const PROFILE_STEPS: PathStep[] = [{ key: 'shared' }, { key: 'authentication-profile' }]

type SeqRow = {
  entry: XmlElement
  key: string
  name: string
  profiles: string[]
  exitOnFailure: boolean
  useDomainFind: boolean
  useUseridDomain: boolean
}

type SeqEditor = {
  isNew: boolean
  originalName: string
  name: string
  profiles: string[]
  exitOnFailure: boolean
  useDomainFind: boolean
  useUseridDomain: boolean
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function readBools(entry: XmlElement): {
  exitOnFailure: boolean
  useDomainFind: boolean
  useUseridDomain: boolean
} {
  return {
    exitOnFailure: readText(entry, 'exit-sequence-on-failure') === 'yes',
    useDomainFind: readText(entry, 'use-domain-find-profile', 'yes') !== 'no',
    useUseridDomain: readText(entry, 'use-userid-domain') === 'yes'
  }
}

function readProfiles(entry: XmlElement): string[] {
  return (childOf(entry, 'authentication-profiles')?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readRow(entry: XmlElement): SeqRow {
  return {
    entry,
    key: entry.attributes.name ?? '',
    name: entry.attributes.name ?? '',
    profiles: readProfiles(entry),
    ...readBools(entry)
  }
}

function toEditor(row: SeqRow): SeqEditor {
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    profiles: [...row.profiles],
    exitOnFailure: row.exitOnFailure,
    useDomainFind: row.useDomainFind,
    useUseridDomain: row.useUseridDomain,
    entry: cloneElement(row.entry)
  }
}

function setBool(entry: XmlElement, tag: string, value: boolean): void {
  const existing = entry.children.find((child) => child.tag === tag)
  if (existing) {
    existing.text = value ? 'yes' : 'no'
    return
  }
  const node = emptyElement(tag)
  node.text = value ? 'yes' : 'no'
  entry.children.push(node)
}

function setMemberNames(entry: XmlElement, tag: string, values: string[]): void {
  const names = values.map((value) => value.trim()).filter(Boolean)
  const existing = entry.children.find((child) => child.tag === tag)
  if (names.length === 0) {
    if (!existing) return
    const hasUnknownContent =
      existing.children.some((child) => child.tag !== 'member') ||
      Object.keys(existing.attributes).length > 0 ||
      existing.text.trim() !== ''
    if (hasUnknownContent) {
      existing.children = existing.children.filter((child) => child.tag !== 'member')
    } else {
      entry.children = entry.children.filter((child) => child !== existing)
    }
    return
  }
  const array = existing ?? emptyElement(tag)
  if (!existing) entry.children.push(array)
  array.children = [
    ...array.children.filter((child) => child.tag !== 'member'),
    ...names.map((name) => {
      const member = emptyElement('member')
      member.text = name
      return member
    })
  ]
}

function applySeq(editor: SeqEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setBool(entry, 'exit-sequence-on-failure', editor.exitOnFailure)
  setBool(entry, 'use-domain-find-profile', editor.useDomainFind)
  setBool(entry, 'use-userid-domain', editor.useUseridDomain)
  setMemberNames(entry, 'authentication-profiles', editor.profiles)
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9 ._-]{1,31}$/.test(value)
}

function entryXPath(name: string): string {
  return `${BASE}/entry[@name='${name.replace(/'/g, '&apos;')}']`
}

function downloadCsv(filename: string, header: string[], rows: string[][]): void {
  const quote = (value: string): string => `"${value.replace(/"/g, '""')}"`
  const lines = rows.map((row) => row.map((cell) => quote(String(cell))).join(','))
  const blob = new Blob([[header.map(quote).join(','), ...lines].join('\r\n')], {
    type: 'text/csv;charset=utf-8'
  })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

export function AuthenticationSequencesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<SeqRow[]>([])
  const [profiles, setProfiles] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<SeqEditor | null>(null)
  const [profileToAdd, setProfileToAdd] = useState('')
  const [profileSelection, setProfileSelection] = useState<string[]>([])
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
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
        const [result, profilesResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE })).catch(emptyIfMissing),
          unwrap(
            window.pa.executeRawApi({
              action: 'get',
              xpath: '/config/shared/authentication-profile'
            })
          ).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, STEPS)
        setEntries(
          (node?.children ?? [])
            .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
            .map(readRow)
        )
        const profilesNode = parseConfigResponse(profilesResult.raw, PROFILE_STEPS)
        setProfiles(
          (profilesNode?.children ?? [])
            .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((child) => child.attributes.name ?? '')
            .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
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
  }, [reloadKey])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      left.name.localeCompare(right.name, undefined, { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((row) => [row.name, row.profiles.join(' ')].join(' ').toLowerCase().includes(needle))
  }, [entries, query])
  const selectedRows = useMemo(
    () => rows.filter((row) => selectedKeys.includes(row.key)),
    [rows, selectedKeys]
  )
  const hasSelection = selectedRows.length > 0
  const allVisibleSelected =
    rows.length > 0 && rows.every((row) => selectedKeys.includes(row.key))

  const toggleRow = (key: string, checked: boolean): void => {
    setSelectedKeys((current) =>
      checked ? [...new Set([...current, key])] : current.filter((item) => item !== key)
    )
  }

  const toggleAllVisible = (checked: boolean): void => {
    setSelectedKeys(checked ? rows.map((row) => row.key) : [])
  }

  const openCreate = (): void => {
    if (offline) return
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      profiles: [],
      exitOnFailure: false,
      useDomainFind: true,
      useUseridDomain: false,
      entry: null
    })
    setProfileToAdd(profiles[0] ?? '')
    setProfileSelection([])
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: SeqRow): void => {
    if (offline) return
    setEditor(toEditor(row))
    setProfileToAdd(profiles.find((name) => !row.profiles.includes(name)) ?? '')
    setProfileSelection([])
    setFormError('')
    setDirty(false)
  }

  const openClone = (row: SeqRow): void => {
    if (offline) return
    setEditor({
      ...toEditor(row),
      isNew: true,
      originalName: '',
      name: uniqueCopyName(row.name, entries.map((item) => item.name), 31),
      entry: null
    })
    setProfileToAdd(profiles.find((name) => !row.profiles.includes(name)) ?? '')
    setProfileSelection([])
    setFormError('')
    setDirty(false)
  }

  const cloneSelected = (): void => {
    if (selectedRows.length !== 1) return
    openClone(selectedRows[0])
  }

  const updateEditor = (patch: Partial<SeqEditor>): void => {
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
          ? 'Changes to this authentication sequence will be lost on close.'
          : '当前身份验证序列的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    setEditor(null)
    setDirty(false)
    setFormError('')
    setProfileSelection([])
    setProfileToAdd('')
  }

  const addProfile = (): void => {
    if (!editor || !profileToAdd || editor.profiles.includes(profileToAdd)) return
    const next = [...editor.profiles, profileToAdd]
    updateEditor({ profiles: next })
    setProfileSelection([])
    setProfileToAdd(profiles.find((name) => !next.includes(name)) ?? '')
  }

  const toggleProfileSelection = (name: string, checked: boolean): void => {
    setProfileSelection((current) =>
      checked ? [...new Set([...current, name])] : current.filter((item) => item !== name)
    )
  }

  const allProfilesSelected = Boolean(
    editor && editor.profiles.length > 0 && profileSelection.length === editor.profiles.length
  )

  const toggleAllProfiles = (checked: boolean): void => {
    setProfileSelection(checked && editor ? [...editor.profiles] : [])
  }

  const removeSelectedProfiles = (): void => {
    if (!editor || profileSelection.length === 0) return
    const next = editor.profiles.filter((name) => !profileSelection.includes(name))
    updateEditor({ profiles: next })
    setProfileSelection([])
    setProfileToAdd(profiles.find((name) => !next.includes(name)) ?? '')
  }

  const moveSelectedProfile = (direction: 'up' | 'down'): void => {
    if (!editor || profileSelection.length !== 1) return
    const index = editor.profiles.indexOf(profileSelection[0])
    if (index < 0) return
    const target = direction === 'up' ? index - 1 : index + 1
    if (target < 0 || target >= editor.profiles.length) return
    const next = [...editor.profiles]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    updateEditor({ profiles: next })
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(
        isEnglish ? 'Enter an authentication sequence name.' : '请输入身份验证序列名称。'
      )
      return
    }
    if (!validName(name)) {
      setFormError(
        isEnglish
          ? 'Name may contain up to 31 letters, numbers, spaces, dots, underscores or hyphens.'
          : '名称最多 31 个字符，仅支持字母、数字、空格、点、下划线和短横线。'
      )
      return
    }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(
        isEnglish
          ? 'An authentication sequence with this name already exists.'
          : '已存在同名身份验证序列。'
      )
      return
    }
    if (editor.profiles.length === 0) {
      setFormError(
        isEnglish
          ? 'Add at least one authentication profile.'
          : '请至少添加一个身份验证配置文件。'
      )
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applySeq(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: BASE, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: entryXPath(editor.originalName),
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `Authentication sequence “${name}” created (not yet committed).`
            : `已创建身份验证序列“${name}”（尚未提交）。`
          : isEnglish
            ? `Authentication sequence “${name}” saved (not yet committed).`
            : `已保存身份验证序列“${name}”（尚未提交）。`,
        'success'
      )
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

  const deleteRows = async (targets: SeqRow[]): Promise<void> => {
    if (offline || targets.length === 0 || deleting) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Authentication Sequence' : '删除身份验证序列',
      message:
        targets.length === 1
          ? isEnglish
            ? `Delete authentication sequence “${targets[0].name}”?`
            : `确定删除身份验证序列“${targets[0].name}”吗？`
          : isEnglish
            ? `Delete ${targets.length} selected authentication sequences?`
            : `确定删除选中的 ${targets.length} 个身份验证序列吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? [
            'Deletion is written to the candidate configuration and takes effect after commit.',
            'An authentication sequence may be referenced by authentication profiles or policies.'
          ]
        : ['删除会写入候选配置，提交后生效。', '身份验证序列可能被身份验证配置文件或策略引用。'],
      danger: true
    })
    if (!ok) return
    setDeleting(true)
    try {
      for (const row of targets) {
        await unwrap(
          window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(row.name) })
        )
      }
      notify(
        isEnglish
          ? `${targets.length} authentication sequence(s) deleted (not yet committed).`
          : `已删除 ${targets.length} 个身份验证序列（尚未提交）。`,
        'success'
      )
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    } finally {
      setDeleting(false)
    }
  }

  const exportCsv = (): void => {
    const header = [
      'Name',
      'Profile List',
      'Exit on Failure',
      'Use Domain Find Profile',
      'Use User-ID Domain'
    ]
    downloadCsv(
      'authentication-sequences.csv',
      header,
      rows.map((row) => [
        row.name,
        row.profiles.join('; '),
        row.exitOnFailure ? 'yes' : 'no',
        row.useDomainFind ? 'yes' : 'no',
        row.useUseridDomain ? 'yes' : 'no'
      ])
    )
  }

  const okDisabled = !editor || saving || !editor.name.trim()
  const title = editor
    ? editor.isNew
      ? isEnglish
        ? 'Authentication Sequence'
        : '身份验证序列'
      : isEnglish
        ? `Authentication Sequence — ${editor.name}`
        : `身份验证序列 — ${editor.name}`
    : ''

  return (
    <div className="page auth-seq-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Authentication Sequence' : '设备 > 身份验证序列'}
        title={isEnglish ? 'Authentication Sequence' : '身份验证序列'}
        description={
          isEnglish
            ? 'Order authentication profiles in sequences that policies can reference.'
            : '将身份验证配置文件按顺序组合成可供策略引用的身份验证序列。'
        }
        actions={
          <>
            <Button
              variant="secondary"
              icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
              onClick={reload}
              disabled={loading}
            >
              {isEnglish ? 'Refresh' : '刷新'}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={offline || loading}
            >
              {isEnglish ? 'New Authentication Sequence' : '新建身份验证序列'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish
              ? 'Failed to load authentication sequences: '
              : '身份验证序列读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link auth-seq-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar auth-seq-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={isEnglish ? 'Search authentication sequences...' : '搜索身份验证序列...'}
          />
          <div className="toolbar-meta auth-seq-toolbar-meta">
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${rows.length} matched` : `筛选出 ${rows.length} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${rows.length} total` : `共 ${rows.length} 条`}</span>
            )}
            {hasSelection ? (
              <Badge tone="neutral">
                {isEnglish ? `${selectedRows.length} selected` : `已选 ${selectedRows.length} 项`}
              </Badge>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              icon={<Copy size={14} />}
              onClick={cloneSelected}
              disabled={offline || selectedRows.length !== 1 || loading}
            >
              {isEnglish ? 'Clone' : '克隆'}
            </Button>
            <Button
              variant="danger"
              size="sm"
              icon={<Trash2 size={14} />}
              loading={deleting}
              onClick={() => void deleteRows(selectedRows)}
              disabled={offline || !hasSelection || loading || deleting}
            >
              {isEnglish ? 'Delete' : '删除'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={<FileDown size={14} />}
              onClick={exportCsv}
              disabled={rows.length === 0}
            >
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <ShieldCheck size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching authentication sequences'
                  : '没有匹配的身份验证序列'
                : isEnglish
                  ? 'No authentication sequences yet'
                  : '还没有身份验证序列'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a sequence to try authentication profiles in order.'
                  : '创建序列以按顺序尝试身份验证配置文件。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={openCreate}
                  disabled={offline || loading}
                >
                  {isEnglish ? 'New Authentication Sequence' : '新建身份验证序列'}
                </Button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table auth-seq-table">
              <colgroup>
                <col style={{ width: 40 }} />
                <col style={{ width: 300 }} />
                <col style={{ width: 120 }} />
                <col />
                <col style={{ width: 132 }} />
              </colgroup>
              <thead>
                <tr>
                  <th className="auth-seq-select">
                    <Checkbox
                      checked={allVisibleSelected}
                      disabled={rows.length === 0}
                      aria-label={isEnglish ? 'Select all sequences' : '选择所有身份验证序列'}
                      onChange={(event) => toggleAllVisible(event.target.checked)}
                    />
                  </th>
                  <th>{isEnglish ? 'Name' : '名称'}</th>
                  <th>{isEnglish ? 'Location' : '位置'}</th>
                  <th>{isEnglish ? 'Profile List' : '配置文件列表'}</th>
                  <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key}>
                    <td className="auth-seq-select">
                      <Checkbox
                        checked={selectedKeys.includes(row.key)}
                        aria-label={isEnglish ? `Select ${row.name}` : `选择 ${row.name}`}
                        onChange={(event) => toggleRow(row.key, event.target.checked)}
                      />
                    </td>
                    <td>
                      {offline ? (
                        <strong>{row.name}</strong>
                      ) : (
                        <button
                          type="button"
                          className="link-cell"
                          title={row.name}
                          onClick={() => openEdit(row)}
                        >
                          {row.name}
                        </button>
                      )}
                    </td>
                    <td>shared</td>
                    <td>{row.profiles.join(', ') || '—'}</td>
                    <td className="col-actions">
                      <div className="row-actions">
                        <IconButton
                          label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`}
                          onClick={() => openEdit(row)}
                          disabled={offline || loading}
                        >
                          <Pencil size={15} />
                        </IconButton>
                        <IconButton
                          label={isEnglish ? `Clone ${row.name}` : `克隆 ${row.name}`}
                          onClick={() => openClone(row)}
                          disabled={offline || loading}
                        >
                          <Copy size={15} />
                        </IconButton>
                        <IconButton
                          label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`}
                          tone="danger"
                          onClick={() => void deleteRows([row])}
                          disabled={offline || loading || deleting}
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
        )}
      </section>

      <Modal
        open={editor !== null}
        title={title}
        width={600}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <>
              <Button
                variant="secondary"
                onClick={() => void requestClose()}
                disabled={saving}
              >
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                loading={saving}
                disabled={okDisabled || offline}
                onClick={() => void save()}
              >
                {isEnglish ? 'Save' : '保存'}
              </Button>
            </>
          ) : undefined
        }
      >
        {editor ? (
          <div className="form-stack auth-seq-editor">
            <Field label={isEnglish ? 'Name' : '名称'} required>
              <TextInput
                value={editor.name}
                disabled={!editor.isNew}
                maxLength={31}
                spellCheck={false}
                autoComplete="off"
                autoFocus={editor.isNew}
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </Field>
            <Checkbox
              checked={editor.exitOnFailure}
              label={
                isEnglish
                  ? 'Exit the sequence on failed authentication'
                  : '认证失败时退出序列'
              }
              onChange={(event) => updateEditor({ exitOnFailure: event.target.checked })}
            />
            <fieldset className="auth-seq-fieldset">
              <legend>
                <Checkbox
                  checked={editor.useDomainFind}
                  label={
                    isEnglish
                      ? 'Use domain to determine authentication profile'
                      : '使用域确定身份验证配置文件'
                  }
                  onChange={(event) => updateEditor({ useDomainFind: event.target.checked })}
                />
              </legend>
              <Checkbox
                checked={editor.useUseridDomain}
                disabled={!editor.useDomainFind}
                label={
                  isEnglish
                    ? 'Use User-ID domain to determine authentication profile'
                    : '使用 User-ID 域确定身份验证配置文件'
                }
                onChange={(event) => updateEditor({ useUseridDomain: event.target.checked })}
              />
            </fieldset>
            <div className="auth-seq-profile-block">
              <div className="table-wrap auth-seq-table-wrap">
                <table className="data-table auth-seq-table auth-seq-profile-table">
                  <colgroup>
                    <col style={{ width: 44 }} />
                    <col />
                  </colgroup>
                  <thead>
                    <tr>
                      <th className="auth-seq-select">
                        <Checkbox
                          checked={allProfilesSelected}
                          disabled={editor.profiles.length === 0}
                          aria-label={
                            isEnglish ? 'Select all profiles' : '选择所有配置文件'
                          }
                          onChange={(event) => toggleAllProfiles(event.target.checked)}
                        />
                      </th>
                      <th>{isEnglish ? 'Authentication Profiles' : '身份验证配置文件'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {editor.profiles.length === 0 ? (
                      <tr>
                        <td colSpan={2} className="auth-seq-empty">
                          {isEnglish
                            ? 'No authentication profiles selected.'
                            : '尚未选择身份验证配置文件。'}
                        </td>
                      </tr>
                    ) : (
                      editor.profiles.map((name) => (
                        <tr key={name}>
                          <td className="auth-seq-select">
                            <Checkbox
                              checked={profileSelection.includes(name)}
                              aria-label={name}
                              onChange={(event) =>
                                toggleProfileSelection(name, event.target.checked)
                              }
                            />
                          </td>
                          <td>{name}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="auth-seq-profile-toolbar">
                <SelectInput
                  value={profileToAdd}
                  aria-label={isEnglish ? 'Profile to add' : '要添加的配置文件'}
                  onChange={(event) => setProfileToAdd(event.target.value)}
                >
                  <option value="" />
                  {profiles
                    .filter((name) => !editor.profiles.includes(name))
                    .map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                </SelectInput>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Plus size={14} />}
                  onClick={addProfile}
                  disabled={!profileToAdd}
                >
                  {isEnglish ? 'Add' : '添加'}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Trash2 size={14} />}
                  onClick={removeSelectedProfiles}
                  disabled={profileSelection.length === 0}
                >
                  {isEnglish ? 'Delete' : '删除'}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<ArrowUp size={14} />}
                  onClick={() => moveSelectedProfile('up')}
                  disabled={
                    profileSelection.length !== 1 ||
                    editor.profiles.indexOf(profileSelection[0]) <= 0
                  }
                >
                  {isEnglish ? 'Move Up' : '上移'}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<ArrowDown size={14} />}
                  onClick={() => moveSelectedProfile('down')}
                  disabled={
                    profileSelection.length !== 1 ||
                    editor.profiles.indexOf(profileSelection[0]) < 0 ||
                    editor.profiles.indexOf(profileSelection[0]) >=
                      editor.profiles.length - 1
                  }
                >
                  {isEnglish ? 'Move Down' : '下移'}
                </Button>
              </div>
            </div>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
