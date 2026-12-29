import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  FileDown,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UsersRound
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
import { usePagedList } from '../lib/use-paged-list'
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
  Pagination,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'

const BASE = '/config/shared/local-user-database/user-group'
const USERS_BASE = '/config/shared/local-user-database/user'
const STEPS: PathStep[] = [
  { key: 'shared' },
  { key: 'local-user-database' },
  { key: 'user-group' }
]
const USER_STEPS: PathStep[] = [
  { key: 'shared' },
  { key: 'local-user-database' },
  { key: 'user' }
]

type GroupRow = {
  entry: XmlElement
  name: string
  users: string[]
}

type GroupEditor = {
  isNew: boolean
  originalName: string
  name: string
  users: string[]
  allLocal: boolean
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readUsers(entry: XmlElement): string[] {
  return (childOf(entry, 'user')?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readRow(entry: XmlElement): GroupRow {
  return {
    entry,
    name: entry.attributes.name ?? '',
    users: readUsers(entry)
  }
}

/**
 * Clone the entry and update only the known `<user><member>` list so unknown
 * children of the entry and of `<user>` remain intact.
 */
function applyGroup(editor: GroupEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  let userNode = childOf(entry, 'user')
  if (!userNode) {
    userNode = emptyElement('user')
    entry.children.push(userNode)
  }
  userNode.children = userNode.children.filter((child) => child.tag !== 'member')
  for (const name of editor.users) {
    const member = emptyElement('member')
    member.text = name
    userNode.children.push(member)
  }
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9 ._-]{1,31}$/.test(value)
}

function xpathName(name: string): string {
  return name.replace(/'/g, '&apos;')
}

function entryXPath(name: string): string {
  return `${BASE}/entry[@name='${xpathName(name)}']`
}

export function LocalUserGroupsPage(): JSX.Element {
  const { language, offline, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<GroupRow[]>([])
  const [localUsers, setLocalUsers] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<GroupEditor | null>(null)
  const [userSelection, setUserSelection] = useState<string[]>([])
  const [userToAdd, setUserToAdd] = useState('')
  const [editorDirty, setEditorDirty] = useState(false)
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
        const [result, usersResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE })).catch(emptyIfMissing),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: USERS_BASE })).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const node = parseConfigResponse(result.raw, STEPS)
        setEntries(
          (node?.children ?? [])
            .filter(
              (child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)
            )
            .map(readRow)
        )
        const usersNode = parseConfigResponse(usersResult.raw, USER_STEPS)
        setLocalUsers(
          (usersNode?.children ?? [])
            .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((child) => child.attributes.name ?? '')
            .sort((left, right) =>
              left.localeCompare(right, isEnglish ? 'en' : 'zh-CN', { numeric: true })
            )
        )
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) {
          setEntries([])
        } else {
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
  }, [isEnglish, reloadKey])

  const canEdit = !offline && !error
  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      left.name.localeCompare(right.name, isEnglish ? 'en' : 'zh-CN', { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((row) =>
      [row.name, row.users.join(' ')].join(' ').toLowerCase().includes(needle)
    )
  }, [entries, isEnglish, query])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filteredRows, query)

  const openCreate = (): void => {
    if (!canEdit) return
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      users: [],
      allLocal: false,
      entry: null
    })
    setUserSelection([])
    setUserToAdd(localUsers[0] ?? '')
    setEditorDirty(false)
    setFormError('')
  }

  const openEdit = (row: GroupRow): void => {
    if (!canEdit) return
    setEditor({
      isNew: false,
      originalName: row.name,
      name: row.name,
      users: [...row.users],
      allLocal: localUsers.length > 0 && localUsers.every((user) => row.users.includes(user)),
      entry: cloneElement(row.entry)
    })
    setUserSelection([])
    setUserToAdd(localUsers.find((user) => !row.users.includes(user)) ?? '')
    setEditorDirty(false)
    setFormError('')
  }

  const openClone = (row: GroupRow): void => {
    if (!canEdit) return
    setEditor({
      isNew: true,
      originalName: '',
      name: uniqueCopyName(row.name, entries.map((item) => item.name), 31),
      users: [...row.users],
      allLocal: false,
      entry: null
    })
    setUserSelection([])
    setUserToAdd(localUsers.find((user) => !row.users.includes(user)) ?? '')
    setEditorDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<GroupEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setEditorDirty(true)
    setFormError('')
  }

  const toggleAll = (checked: boolean): void => {
    updateEditor({ allLocal: checked, users: checked ? [...localUsers] : [] })
    setUserSelection([])
    setUserToAdd(checked ? '' : localUsers[0] ?? '')
  }

  const availableUsers = editor ? localUsers.filter((name) => !editor.users.includes(name)) : []
  const toggleUserSelection = (name: string, checked: boolean): void =>
    setUserSelection((current) =>
      checked ? [...new Set([...current, name])] : current.filter((item) => item !== name)
    )
  const allUsersSelected = Boolean(
    editor && editor.users.length > 0 && userSelection.length === editor.users.length
  )
  const toggleAllUserSelection = (checked: boolean): void =>
    setUserSelection(checked && editor ? [...editor.users] : [])

  const addEditorUser = (): void => {
    if (!editor || editor.allLocal || !userToAdd || editor.users.includes(userToAdd)) return
    const next = [...editor.users, userToAdd]
    updateEditor({ users: next, allLocal: false })
    setUserSelection([])
    setUserToAdd(localUsers.find((name) => !next.includes(name)) ?? '')
  }

  const removeSelectedUsers = (): void => {
    if (!editor || editor.allLocal || userSelection.length === 0) return
    updateEditor({
      users: editor.users.filter((name) => !userSelection.includes(name)),
      allLocal: false
    })
    setUserSelection([])
  }

  const closeEditor = (): void => {
    setEditor(null)
    setEditorDirty(false)
    setFormError('')
    setUserSelection([])
    setUserToAdd('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (editorDirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this local user group will be lost on close.'
          : '当前本地用户组的修改尚未保存，关闭后会丢失。',
        confirmLabel: isEnglish ? 'Discard' : '放弃修改',
        danger: true
      })
      if (!ok) return
    }
    closeEditor()
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || !canEdit) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a local user group name.' : '请输入本地用户组名称。')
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
      setFormError(isEnglish ? 'A local user group with this name already exists.' : '已存在同名本地用户组。')
      return
    }
    if (editor.users.length === 0) {
      setFormError(isEnglish ? 'Select at least one local user.' : '请至少选择一个本地用户。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyGroup(editor)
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
            ? `Local user group “${name}” created (not yet committed).`
            : `已创建本地用户组“${name}”（尚未提交）。`
          : isEnglish
            ? `Local user group “${name}” saved (not yet committed).`
            : `已保存本地用户组“${name}”（尚未提交）。`,
        'success'
      )
      closeEditor()
      reload()
    } catch (saveError) {
      const message = messageOf(saveError)
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${message}`)
      notify(`${isEnglish ? 'Save failed: ' : '保存失败：'}${message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (row: GroupRow): Promise<void> => {
    if (!canEdit) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Local User Group' : '删除本地用户组',
      message: isEnglish
        ? `Delete local user group “${row.name}”?`
        : `确定删除本地用户组“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(row.name) }))
      notify(
        isEnglish
          ? `Local user group “${row.name}” deleted (not yet committed).`
          : `已删除本地用户组“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Users']
    const lines = filteredRows.map((row) =>
      [row.name, row.users.join('; ')]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'local-user-groups.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const submitEditor = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const loadingState = loading && entries.length === 0 && !error

  return (
    <div className="page">
      <PageHeader
        eyebrow={
          isEnglish ? 'Device > Local User Database > User Groups' : '设备 > 本地用户数据库 > 用户组'
        }
        title={isEnglish ? 'Local User Groups' : '本地用户组'}
        description={
          isEnglish
            ? 'Groups of local users for policy matching and authentication.'
            : '由本地用户组成的用户组，用于策略匹配与身份验证。'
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
            <Button variant="secondary" icon={<FileDown size={15} />} onClick={exportCsv}>
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={!canEdit || loading}
            >
              {isEnglish ? 'Add Local User Group' : '新建本地用户组'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：本地用户组编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load local user groups: ' : '本地用户组读取失败：'}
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
            placeholder={isEnglish ? 'Search group or user name...' : '搜索用户组名称或本地用户...'}
          />
          <div className="toolbar-meta" style={{ gap: 10 }}>
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${total} matched` : `筛选出 ${total} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${filteredRows.length} total` : `共 ${filteredRows.length} 条`}</span>
            )}
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : filteredRows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <UsersRound size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching local user groups'
                  : '没有匹配的本地用户组'
                : isEnglish
                  ? 'No local user groups yet'
                  : '还没有本地用户组'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a group and choose the local users that belong to it.'
                  : '创建用户组并选择其中的本地用户。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>{isEnglish ? 'Clear search' : '清除搜索'}</Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={openCreate}
                  disabled={!canEdit}
                >
                  {isEnglish ? 'Add Local User Group' : '新建本地用户组'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: '28%' }}>{isEnglish ? 'Name' : '名称'}</th>
                    <th style={{ width: '14%' }}>{isEnglish ? 'Location' : '位置'}</th>
                    <th>{isEnglish ? 'Local Users' : '本地用户'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.name}>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          title={row.name}
                          onClick={() => openEdit(row)}
                          disabled={!canEdit}
                        >
                          {row.name}
                        </button>
                      </td>
                      <td>
                        <span className="muted">shared</span>
                      </td>
                      <td>{row.users.length > 0 ? row.users.join(', ') : <span className="muted">—</span>}</td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`}
                            onClick={() => openEdit(row)}
                            disabled={!canEdit}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Clone ${row.name}` : `克隆 ${row.name}`}
                            onClick={() => openClone(row)}
                            disabled={!canEdit}
                          >
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`}
                            tone="danger"
                            onClick={() => void remove(row)}
                            disabled={!canEdit}
                          >
                            <Trash2 size={16} />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? 'New Local User Group'
                : '新建本地用户组'
              : isEnglish
                ? `Edit Local User Group “${editor.originalName}”`
                : `编辑本地用户组“${editor.originalName}”`
            : ''
        }
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={760}
        onClose={() => void requestClose()}
        footer={
          editor ? (
            <>
              <Button variant="secondary" onClick={() => void requestClose()} disabled={saving}>
                {isEnglish ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                type="submit"
                form="local-user-group-editor-form"
                loading={saving}
                disabled={!editor.name.trim() || saving || !canEdit}
              >
                {isEnglish ? 'Save' : '保存'}
              </Button>
            </>
          ) : undefined
        }
      >
        {editor ? (
          <form id="local-user-group-editor-form" className="form-stack" onSubmit={submitEditor}>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <Field
              label={isEnglish ? 'Name' : '名称'}
              required
              hint={
                isEnglish
                  ? 'Up to 31 letters, numbers, spaces, dots, underscores or hyphens.'
                  : '最多 31 个字符，仅支持字母、数字、空格、点、下划线和短横线。'
              }
            >
              <TextInput
                value={editor.name}
                disabled={!editor.isNew || saving}
                maxLength={31}
                spellCheck={false}
                autoComplete="off"
                autoFocus={editor.isNew}
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </Field>
            <Checkbox
              checked={editor.allLocal}
              disabled={saving}
              label={isEnglish ? 'All Local Users' : '所有本地用户'}
              onChange={(event) => toggleAll(event.target.checked)}
            />
            <div className="form-section-title">
              {isEnglish ? 'Local Users' : '本地用户'}
            </div>
            <div className="table-wrap" style={{ maxHeight: 280, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
              <table className="data-table" style={{ minWidth: 420 }}>
                <thead>
                  <tr>
                    <th style={{ width: 46 }}>
                      <Checkbox
                        checked={editor.allLocal || allUsersSelected}
                        disabled={saving || editor.allLocal || editor.users.length === 0}
                        aria-label={isEnglish ? 'Select all listed users' : '选择所有列出的用户'}
                        onChange={(event) => toggleAllUserSelection(event.target.checked)}
                      />
                    </th>
                    <th>{isEnglish ? 'User' : '用户'}</th>
                  </tr>
                </thead>
                <tbody>
                  {editor.users.length === 0 ? (
                    <tr>
                      <td colSpan={2}>
                        <span className="muted">
                          {isEnglish ? 'No local users selected.' : '尚未选择本地用户。'}
                        </span>
                      </td>
                    </tr>
                  ) : (
                    editor.users.map((name) => (
                      <tr key={name}>
                        <td>
                          <Checkbox
                            checked={editor.allLocal || userSelection.includes(name)}
                            disabled={saving || editor.allLocal}
                            aria-label={isEnglish ? `Select ${name}` : `选择 ${name}`}
                            onChange={(event) => toggleUserSelection(name, event.target.checked)}
                          />
                        </td>
                        <td>{name}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <div style={{ flex: '1 1 220px', minWidth: 180 }}>
                <SelectInput
                  value={userToAdd}
                  disabled={saving || editor.allLocal || availableUsers.length === 0}
                  aria-label={isEnglish ? 'User to add' : '要添加的用户'}
                  onChange={(event) => setUserToAdd(event.target.value)}
                >
                  <option value="">{isEnglish ? 'Select user...' : '选择用户...'}</option>
                  {availableUsers.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </SelectInput>
              </div>
              <Button
                variant="secondary"
                icon={<Plus size={14} />}
                onClick={addEditorUser}
                disabled={saving || editor.allLocal || !userToAdd}
              >
                {isEnglish ? 'Add' : '添加'}
              </Button>
              <Button
                variant="danger"
                icon={<Trash2 size={14} />}
                onClick={removeSelectedUsers}
                disabled={saving || editor.allLocal || userSelection.length === 0}
              >
                {isEnglish ? 'Remove Selected' : '移除所选'}
              </Button>
            </div>
            <div className="field-hint">
              {isEnglish
                ? 'Check listed users to select them, then use Add or Remove Selected. The group must contain at least one local user.'
                : '勾选列表中的用户后，可使用“添加”或“移除所选”。用户组至少需要包含一个本地用户。'}
            </div>
            {localUsers.length === 0 ? (
              <Notice tone="info">
                {isEnglish
                  ? 'No local users exist under Device > Local User Database > Users.'
                  : 'Device > Local User Database > Users 中还没有本地用户。'}
              </Notice>
            ) : null}
          </form>
        ) : null}
      </Drawer>
    </div>
  )
}
