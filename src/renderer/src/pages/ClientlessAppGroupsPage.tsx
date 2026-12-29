import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CircleMinus,
  CirclePlus,
  Copy,
  FileDown,
  Grid2X2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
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
import { usePagedList } from '../lib/use-paged-list'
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
  Pagination,
  SearchInput,
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './ClientlessAppGroupsPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const MAX_NAME = 31
const MAX_MEMBERS = 200

interface ClientlessGroupRow {
  entry: XmlElement
  name: string
  members: string[]
}

interface ClientlessGroupEditor {
  isNew: boolean
  originalName: string
  name: string
  members: string[]
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function membersOf(entry: XmlElement): string[] {
  return (childOf(entry, 'members')?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readRow(entry: XmlElement): ClientlessGroupRow {
  return { entry, name: entry.attributes.name ?? '', members: membersOf(entry) }
}

function escapePredicate(value: string): string {
  return value.replace(/'/g, '&apos;')
}

export function ClientlessAppGroupsPage(): JSX.Element {
  const { offline, language, session, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/global-protect/clientless-app-group`
  const appsXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/global-protect/clientless-app`
  const groupSteps = useMemo<PathStep[]>(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'global-protect' },
      { key: 'clientless-app-group' }
    ],
    [vsysName]
  )
  const appSteps = useMemo<PathStep[]>(
    () => [
      { key: 'devices' },
      { key: 'entry', name: DEVICE_NAME },
      { key: 'vsys' },
      { key: 'entry', name: vsysName },
      { key: 'global-protect' },
      { key: 'clientless-app' }
    ],
    [vsysName]
  )

  const [rows, setRows] = useState<ClientlessGroupRow[]>([])
  const [clientlessApps, setClientlessApps] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<ClientlessGroupEditor | null>(null)
  const [memberSelection, setMemberSelection] = useState<number[]>([])
  const [memberChoice, setMemberChoice] = useState('')
  const [saving, setSaving] = useState(false)
  const [cloning, setCloning] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const [groupResult, appsResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath })),
          window.pa
            .executeRawApi({ action: 'get', xpath: appsXPath })
            .then((response) => (response.ok ? response.data : null))
            .catch(() => null)
        ])
        if (cancelled) return
        const node = parseConfigResponse(groupResult.raw, groupSteps)
        setRows(
          (node?.children ?? [])
            .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
            .map(readRow)
            .sort((left, right) =>
              left.name.localeCompare(right.name, undefined, { numeric: true })
            )
        )
        const appsNode = appsResult ? parseConfigResponse(appsResult.raw, appSteps) : null
        setClientlessApps(
          (appsNode?.children ?? [])
            .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((child) => child.attributes.name ?? '')
            .sort((left, right) =>
              left.localeCompare(right, undefined, { numeric: true })
            )
        )
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setRows([])
        else {
          setError(messageOf(loadError))
          setRows([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [appsXPath, appSteps, baseXPath, groupSteps, reloadKey])

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter(
      (row) => !needle || [row.name, row.members.join(' ')].join(' ').toLowerCase().includes(needle)
    )
  }, [query, rows])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filteredRows, query)

  const openCreate = (): void => {
    if (offline) return
    setEditor({ isNew: true, originalName: '', name: '', members: [], entry: null })
    setMemberSelection([])
    setMemberChoice('')
    setFormError('')
  }

  const openEdit = (row: ClientlessGroupRow): void => {
    if (offline) return
    setEditor({
      isNew: false,
      originalName: row.name,
      name: row.name,
      members: [...row.members],
      entry: cloneElement(row.entry)
    })
    setMemberSelection([])
    setMemberChoice('')
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }

  const updateEditor = (patch: Partial<ClientlessGroupEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const availableApps = useMemo(() => {
    if (!editor) return []
    return [...new Set([...clientlessApps, ...editor.members])]
      .filter((name) => !editor.members.includes(name))
      .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
  }, [clientlessApps, editor])

  const toggleMember = (index: number, checked: boolean): void => {
    setMemberSelection((current) =>
      checked ? [...new Set([...current, index])] : current.filter((item) => item !== index)
    )
  }

  const toggleAllMembers = (checked: boolean): void => {
    if (!editor) return
    setMemberSelection(checked ? editor.members.map((_, index) => index) : [])
  }

  const addMember = (): void => {
    if (!editor || !memberChoice) return
    if (editor.members.includes(memberChoice)) return
    if (editor.members.length >= MAX_MEMBERS) {
      setFormError(
        isEnglish
          ? `At most ${MAX_MEMBERS} applications can be selected.`
          : `最多可选择 ${MAX_MEMBERS} 个应用程序。`
      )
      return
    }
    const next = [...editor.members, memberChoice]
    updateEditor({ members: next })
    setMemberChoice('')
    setMemberSelection([next.length - 1])
  }

  const removeSelectedMembers = (): void => {
    if (!editor || memberSelection.length === 0) return
    const remove = new Set(memberSelection)
    updateEditor({ members: editor.members.filter((_, index) => !remove.has(index)) })
    setMemberSelection([])
  }

  const moveSelectedMember = (delta: -1 | 1): void => {
    if (!editor || memberSelection.length !== 1) return
    const index = memberSelection[0]
    const target = index + delta
    if (target < 0 || target >= editor.members.length) return
    const next = [...editor.members]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    updateEditor({ members: next })
    setMemberSelection([target])
  }

  const applyEditor = (draft: ClientlessGroupEditor): XmlElement => {
    const updated = draft.isNew
      ? emptyElement('entry', { name: draft.name.trim() })
      : cloneElement(draft.entry ?? emptyElement('entry', { name: draft.originalName }))
    updated.attributes.name = draft.name.trim()
    const existingMembers = childOf(updated, 'members')
    updated.children = updated.children.filter((child) => child.tag !== 'members')
    const hasUnknownMembers = Boolean(
      existingMembers?.children.some((child) => child.tag !== 'member') ||
        (existingMembers && Object.keys(existingMembers.attributes).length > 0)
    )
    if (draft.members.length > 0 || hasUnknownMembers) {
      const members = existingMembers ? cloneElement(existingMembers) : emptyElement('members')
      members.children = members.children.filter((child) => child.tag !== 'member')
      for (const member of draft.members) {
        const node = emptyElement('member')
        node.text = member
        members.children.push(node)
      }
      updated.children.push(members)
    }
    return updated
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a group name.' : '请输入组名称。')
      return
    }
    if (name.length > MAX_NAME) {
      setFormError(
        isEnglish
          ? `The group name can be up to ${MAX_NAME} characters.`
          : `组名称最多 ${MAX_NAME} 个字符。`
      )
      return
    }
    if (editor.isNew && rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A group with this name already exists.' : '已存在同名组。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const updated = applyEditor(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: baseXPath, element: serializeElement(updated) }
            : {
                action: 'edit',
                xpath: `${baseXPath}/entry[@name='${escapePredicate(editor.originalName)}']`,
                element: serializeElement(updated)
              }
        )
      )
      notify(
        isEnglish
          ? `Clientless application group “${name}” saved (not yet committed).`
          : `已保存无客户端应用程序组“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const deleteRow = async (row: ClientlessGroupRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish
        ? 'Delete Clientless Application Group'
        : '删除无客户端应用程序组',
      message: isEnglish
        ? `Delete clientless application group “${row.name}”?`
        : `确定删除无客户端应用程序组“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: `${baseXPath}/entry[@name='${escapePredicate(row.name)}']`
        })
      )
      notify(
        isEnglish
          ? `Clientless application group “${row.name}” deleted (not yet committed).`
          : `已删除无客户端应用程序组“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(
        `${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`,
        'error'
      )
    }
  }

  const cloneRow = async (row: ClientlessGroupRow): Promise<void> => {
    if (offline || cloning) return
    const name = uniqueCopyName(
      row.name,
      rows.map((item) => item.name),
      MAX_NAME
    )
    setCloning(true)
    try {
      const copied = cloneElement(row.entry)
      copied.attributes.name = name
      await unwrap(
        window.pa.executeRawApi({
          action: 'set',
          xpath: baseXPath,
          element: serializeElement(copied)
        })
      )
      notify(
        isEnglish
          ? `Cloned “${row.name}” as “${name}” (not yet committed).`
          : `已将“${row.name}”克隆为“${name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (cloneError) {
      notify(
        `${isEnglish ? 'Clone failed: ' : '克隆失败：'}${messageOf(cloneError)}`,
        'error'
      )
    } finally {
      setCloning(false)
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Applications']
    const lines = rows.map((row) =>
      [row.name, vsysName, row.members.join('; ')]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'clientless-app-groups.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const submitEditor = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const loadingState = loading && rows.length === 0 && !error
  const allMembersSelected =
    Boolean(editor?.members.length) && memberSelection.length === editor?.members.length

  return (
    <div className="page gp-cpg-page">
      <PageHeader
        eyebrow={
          isEnglish
            ? 'Network > GlobalProtect > Clientless App Groups'
            : '网络 > GlobalProtect > 无客户端应用组'
        }
        title={isEnglish ? 'Clientless App Groups' : '无客户端应用组'}
        description={
          isEnglish
            ? 'Group clientless applications for GlobalProtect portal and gateway policies. Changes are written to the candidate configuration.'
            : '将无客户端应用分组，供 GlobalProtect 门户与网关策略使用。修改写入候选配置。'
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
              variant="secondary"
              icon={<FileDown size={15} />}
              onClick={exportCsv}
              disabled={rows.length === 0}
            >
              {isEnglish ? 'Export CSV' : '导出 CSV'}
            </Button>
            <Button
              variant="primary"
              icon={<Plus size={16} />}
              onClick={openCreate}
              disabled={offline || loading}
            >
              {isEnglish ? 'Add Group' : '添加组'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish
            ? 'Offline: editing is disabled.'
            : '当前离线：无客户端应用程序组编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish
              ? 'Failed to load clientless application groups: '
              : '无客户端应用程序组读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link gp-cpg-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish ? 'Search group or application...' : '搜索组或应用程序...'
            }
          />
          <div className="toolbar-meta">
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${total} matched` : `筛选出 ${total} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${rows.length} total` : `共 ${rows.length} 条`}</span>
            )}
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : filteredRows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={24} /> : <Grid2X2 size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching clientless application groups'
                  : '没有匹配的无客户端应用程序组'
                : isEnglish
                  ? 'No clientless application groups yet'
                  : '还没有无客户端应用程序组'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a group and choose the clientless applications it contains.'
                  : '创建组并选择其中包含的无客户端应用。'
            }
            action={
              query ? (
                <Button variant="secondary" onClick={() => setQuery('')}>
                  {isEnglish ? 'Clear search' : '清除搜索'}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={15} />}
                  onClick={openCreate}
                  disabled={offline}
                >
                  {isEnglish ? 'Add Group' : '添加组'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table gp-cpg-table">
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Name' : '名称'}</th>
                    <th>{isEnglish ? 'Location' : '位置'}</th>
                    <th>{isEnglish ? 'Applications' : '应用程序'}</th>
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
                          disabled={offline}
                        >
                          {row.name}
                        </button>
                      </td>
                      <td>{vsysName}</td>
                      <td className="gp-cpg-apps-cell">
                        {row.members.length > 0 ? row.members.join(', ') : '—'}
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? 'Edit' : '编辑'}
                            onClick={() => openEdit(row)}
                            disabled={offline}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? 'Clone' : '克隆'}
                            onClick={() => void cloneRow(row)}
                            disabled={offline || cloning}
                          >
                            <Copy size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? 'Delete' : '删除'}
                            tone="danger"
                            onClick={() => void deleteRow(row)}
                            disabled={offline}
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

      <Modal
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? 'Add Clientless Application Group'
                : '添加无客户端应用程序组'
              : isEnglish
                ? 'Edit Clientless Application Group'
                : '编辑无客户端应用程序组'
            : ''
        }
        onClose={closeEditor}
        width={640}
        footer={
          <>
            <Button variant="secondary" onClick={closeEditor} disabled={saving}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="gp-cpg-form"
              loading={saving}
              disabled={!editor || saving || offline}
            >
              {isEnglish ? 'Save' : '保存'}
            </Button>
          </>
        }
      >
        {editor ? (
          <form id="gp-cpg-form" className="form-stack" onSubmit={submitEditor}>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <Field label={isEnglish ? 'Name' : '名称'} required htmlFor="gp-cpg-name">
              <TextInput
                id="gp-cpg-name"
                value={editor.name}
                disabled={!editor.isNew || saving}
                maxLength={MAX_NAME}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </Field>

            <Field label={isEnglish ? 'Applications' : '应用程序'}>
              <div className="gp-cpg-members">
                <div className="table-wrap gp-cpg-members-wrap">
                  <table className="data-table gp-cpg-members-table">
                    <thead>
                      <tr>
                        <th className="gp-cpg-check-col">
                          <Checkbox
                            aria-label={
                              isEnglish ? 'Select all applications' : '全选应用程序'
                            }
                            checked={allMembersSelected}
                            disabled={saving || editor.members.length === 0}
                            onChange={(event) => toggleAllMembers(event.target.checked)}
                          />
                        </th>
                        <th>{isEnglish ? 'Applications' : '应用程序'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {editor.members.length === 0 ? (
                        <tr>
                          <td colSpan={2} className="gp-cpg-empty-cell">
                            {isEnglish
                              ? 'No applications selected.'
                              : '尚未选择应用程序。'}
                          </td>
                        </tr>
                      ) : (
                        editor.members.map((member, index) => (
                          <tr
                            key={`${member}-${index}`}
                            className={
                              memberSelection.includes(index) ? 'gp-cpg-row-selected' : undefined
                            }
                          >
                            <td className="gp-cpg-check-col">
                              <Checkbox
                                aria-label={
                                  isEnglish ? `Select ${member}` : `选择 ${member}`
                                }
                                checked={memberSelection.includes(index)}
                                disabled={saving}
                                onChange={(event) =>
                                  toggleMember(index, event.target.checked)
                                }
                              />
                            </td>
                            <td>{member}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="gp-cpg-picker">
                  <SelectInput
                    id="gp-cpg-app-choice"
                    value={memberChoice}
                    disabled={availableApps.length === 0 || saving}
                    onChange={(event) => setMemberChoice(event.target.value)}
                  >
                    <option value="">
                      {availableApps.length === 0
                        ? isEnglish
                          ? 'No available clientless applications'
                          : '没有可用的无客户端应用'
                        : isEnglish
                          ? 'Select an application...'
                          : '选择应用程序...'}
                    </option>
                    {availableApps.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </SelectInput>
                  <Button
                    variant="secondary"
                    icon={<CirclePlus size={14} />}
                    onClick={addMember}
                    disabled={!memberChoice || offline || saving}
                  >
                    {isEnglish ? 'Add' : '添加'}
                  </Button>
                </div>
                <div className="gp-cpg-toolbar">
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<CircleMinus size={14} />}
                    onClick={removeSelectedMembers}
                    disabled={memberSelection.length === 0 || saving}
                  >
                    {isEnglish ? 'Delete' : '删除'}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<ArrowUp size={14} />}
                    onClick={() => moveSelectedMember(-1)}
                    disabled={
                      memberSelection.length !== 1 || memberSelection[0] <= 0 || saving
                    }
                  >
                    {isEnglish ? 'Move Up' : '上移'}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<ArrowDown size={14} />}
                    onClick={() => moveSelectedMember(1)}
                    disabled={
                      memberSelection.length !== 1 ||
                      memberSelection[0] >= editor.members.length - 1 ||
                      saving
                    }
                  >
                    {isEnglish ? 'Move Down' : '下移'}
                  </Button>
                </div>
              </div>
            </Field>
          </form>
        ) : null}
      </Modal>
    </div>
  )
}
