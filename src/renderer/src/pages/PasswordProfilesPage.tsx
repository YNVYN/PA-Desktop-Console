import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, KeyRound, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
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
  EmptyState,
  Field,
  IconButton,
  Modal,
  Notice,
  PageHeader,
  Pagination,
  SearchInput,
  SkeletonRows,
  TextInput
} from '../components/ui'

const BASE = '/config/mgt-config/password-profile'
const STEPS: PathStep[] = [{ key: 'mgt-config' }, { key: 'password-profile' }]

type PwRow = {
  entry: XmlElement
  name: string
  expirationPeriod: string
  warningPeriod: string
  loginCount: string
  gracePeriod: string
}

type PwEditor = {
  isNew: boolean
  originalName: string
  name: string
  expirationPeriod: string
  warningPeriod: string
  loginCount: string
  gracePeriod: string
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function readRow(entry: XmlElement): PwRow {
  const change = childOf(entry, 'password-change')
  return {
    entry,
    name: entry.attributes.name ?? '',
    expirationPeriod: readText(change, 'expiration-period', '0') || '0',
    warningPeriod: readText(change, 'expiration-warning-period', '0') || '0',
    loginCount: readText(change, 'post-expiration-admin-login-count', '0') || '0',
    gracePeriod: readText(change, 'post-expiration-grace-period', '0') || '0'
  }
}

function toEditor(row: PwRow): PwEditor {
  return {
    isNew: false,
    originalName: row.name,
    name: row.name,
    expirationPeriod: row.expirationPeriod,
    warningPeriod: row.warningPeriod,
    loginCount: row.loginCount,
    gracePeriod: row.gracePeriod,
    entry: cloneElement(row.entry)
  }
}

function setLeaf(parent: XmlElement, tag: string, value: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  const trimmed = value.trim()
  if (!trimmed) return
  const node = emptyElement(tag)
  node.text = trimmed
  parent.children.push(node)
}

/**
 * Clone the entry and update only the known fields so unknown PAN-OS children,
 * attributes and siblings of `password-change` survive a save.
 */
function applyProfile(editor: PwEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  let change = childOf(entry, 'password-change')
  if (!change) {
    change = emptyElement('password-change')
    entry.children.push(change)
  }
  setLeaf(change, 'expiration-period', editor.expirationPeriod)
  setLeaf(change, 'expiration-warning-period', editor.warningPeriod)
  setLeaf(change, 'post-expiration-admin-login-count', editor.loginCount)
  setLeaf(change, 'post-expiration-grace-period', editor.gracePeriod)
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z][A-Za-z0-9._-]{0,30}$/.test(value)
}

function validNumber(value: string, min: number, max: number): boolean {
  return /^\d+$/.test(value.trim()) && Number(value) >= min && Number(value) <= max
}

function xpathName(name: string): string {
  return name.replace(/'/g, '&apos;')
}

function entryXPath(name: string): string {
  return `${BASE}/entry[@name='${xpathName(name)}']`
}

export function PasswordProfilesPage(): JSX.Element {
  const { language, offline, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<PwRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<PwEditor | null>(null)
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
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE }))
        if (cancelled) return
        const node = parseConfigResponse(result.raw, STEPS)
        setEntries(
          (node?.children ?? [])
            .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
            .map(readRow)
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
  }, [reloadKey])

  const canEdit = !offline && !error
  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...entries].sort((left, right) =>
      left.name.localeCompare(right.name, isEnglish ? 'en' : 'zh-CN', { numeric: true })
    )
    if (!needle) return sorted
    return sorted.filter((row) =>
      [row.name, row.expirationPeriod, row.warningPeriod, row.loginCount, row.gracePeriod]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [entries, isEnglish, query])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filteredRows, query)

  const openCreate = (): void => {
    if (!canEdit) return
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      expirationPeriod: '0',
      warningPeriod: '0',
      loginCount: '0',
      gracePeriod: '0',
      entry: null
    })
    setEditorDirty(false)
    setFormError('')
  }

  const openEdit = (row: PwRow): void => {
    if (!canEdit) return
    setEditor(toEditor(row))
    setEditorDirty(false)
    setFormError('')
  }

  const openClone = (row: PwRow): void => {
    if (!canEdit) return
    setEditor({
      isNew: true,
      originalName: '',
      name: uniqueCopyName(row.name, entries.map((item) => item.name), 31),
      expirationPeriod: row.expirationPeriod,
      warningPeriod: row.warningPeriod,
      loginCount: row.loginCount,
      gracePeriod: row.gracePeriod,
      entry: null
    })
    setEditorDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<PwEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setEditorDirty(true)
    setFormError('')
  }

  const closeEditor = (): void => {
    setEditor(null)
    setEditorDirty(false)
    setFormError('')
  }

  const requestClose = async (): Promise<void> => {
    if (saving) return
    if (editorDirty) {
      const ok = await confirm({
        title: isEnglish ? 'Discard unsaved changes?' : '放弃未保存的修改？',
        message: isEnglish
          ? 'Changes to this password profile will be lost on close.'
          : '当前密码配置文件的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a password profile name.' : '请输入密码配置文件名称。')
      return
    }
    if (!validName(name)) {
      setFormError(
        isEnglish
          ? 'Name must start with a letter and may contain up to 31 letters, numbers, dots, underscores or hyphens.'
          : '名称必须以字母开头，最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
      )
      return
    }
    if (editor.isNew && entries.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A password profile with this name already exists.' : '已存在同名密码配置文件。')
      return
    }
    if (!validNumber(editor.expirationPeriod, 0, 365)) {
      setFormError(
        isEnglish ? 'Required Password Change Period must be 0–365 days.' : '密码修改周期必须为 0–365 天。'
      )
      return
    }
    if (!validNumber(editor.warningPeriod, 0, 30)) {
      setFormError(isEnglish ? 'Expiration Warning Period must be 0–30 days.' : '到期提醒周期必须为 0–30 天。')
      return
    }
    if (!validNumber(editor.loginCount, 0, 3)) {
      setFormError(
        isEnglish
          ? 'Post Expiration Admin Login Count must be 0–3.'
          : '到期后管理员登录次数必须为 0–3。'
      )
      return
    }
    if (!validNumber(editor.gracePeriod, 0, 30)) {
      setFormError(
        isEnglish ? 'Post Expiration Grace Period must be 0–30 days.' : '到期后宽限期必须为 0–30 天。'
      )
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyProfile(editor)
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
            ? `Password profile “${name}” created (not yet committed).`
            : `已创建密码配置文件“${name}”（尚未提交）。`
          : isEnglish
            ? `Password profile “${name}” saved (not yet committed).`
            : `已保存密码配置文件“${name}”（尚未提交）。`,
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

  const remove = async (row: PwRow): Promise<void> => {
    if (!canEdit) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Password Profile' : '删除密码配置文件',
      message: isEnglish
        ? `Delete password profile “${row.name}”?`
        : `确定删除密码配置文件“${row.name}”吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish
        ? [
            'Deletion is written to the candidate configuration and takes effect after commit.',
            'A password profile may be referenced by administrators or admin roles.'
          ]
        : ['删除会写入候选配置，提交后生效。', '密码配置文件可能被管理员或管理角色引用。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: entryXPath(row.name) }))
      notify(
        isEnglish
          ? `Password profile “${row.name}” deleted (not yet committed).`
          : `已删除密码配置文件“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const submitEditor = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const optionSummary = (row: PwRow): JSX.Element => (
    <div className="chips">
      <Badge tone="neutral">
        {isEnglish ? `Expire ${row.expirationPeriod}d` : `过期 ${row.expirationPeriod} 天`}
      </Badge>
      <Badge tone="neutral">
        {isEnglish ? `Warn ${row.warningPeriod}d` : `提醒 ${row.warningPeriod} 天`}
      </Badge>
      <Badge tone="neutral">
        {isEnglish ? `Logins ${row.loginCount}` : `登录次数 ${row.loginCount}`}
      </Badge>
      <Badge tone="neutral">
        {isEnglish ? `Grace ${row.gracePeriod}d` : `宽限 ${row.gracePeriod} 天`}
      </Badge>
    </div>
  )

  const loadingState = loading && entries.length === 0 && !error

  return (
    <div className="page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Password Profiles' : '设备 > 密码配置文件'}
        title={isEnglish ? 'Password Profiles' : '密码配置文件'}
        description={
          isEnglish
            ? 'Password expiration, warning, post-expiration login and grace settings for administrators.'
            : '管理员的密码过期、提醒、过期后登录次数与宽限期设置。'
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
              disabled={!canEdit || loading}
            >
              {isEnglish ? 'Add Password Profile' : '新建密码配置文件'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：密码配置文件编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load password profiles: ' : '密码配置文件读取失败：'}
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
            placeholder={
              isEnglish ? 'Search name or expiration values...' : '搜索名称或过期相关取值...'
            }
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
            icon={query ? <Search size={24} /> : <KeyRound size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching password profiles'
                  : '没有匹配的密码配置文件'
                : isEnglish
                  ? 'No password profiles yet'
                  : '还没有密码配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile to control password expiration, warning periods and post-expiration login limits.'
                  : '创建配置文件以控制密码过期周期、到期提醒以及过期后登录次数与宽限期。'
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
                  {isEnglish ? 'Add Password Profile' : '新建密码配置文件'}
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
                    <th style={{ width: '30%' }}>{isEnglish ? 'Name' : '名称'}</th>
                    <th>{isEnglish ? 'Options' : '选项'}</th>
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
                      <td>{optionSummary(row)}</td>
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

      <Modal
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? 'New Password Profile'
                : '新建密码配置文件'
              : isEnglish
                ? 'Edit Password Profile'
                : '编辑密码配置文件'
            : ''
        }
        onClose={() => void requestClose()}
        width={520}
        footer={
          <>
            <Button onClick={() => void requestClose()} disabled={saving}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="password-profile-editor-form"
              loading={saving}
              disabled={!editor || saving || !editor.name.trim() || !canEdit}
            >
              {isEnglish ? 'Save' : '保存'}
            </Button>
          </>
        }
      >
        {editor ? (
          <form id="password-profile-editor-form" className="form-stack" onSubmit={submitEditor}>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <p className="modal-description">
              {isEnglish
                ? 'Changes are written to the candidate configuration and take effect after commit.'
                : '保存后写入候选配置，提交后生效。'}
            </p>
            <Field
              label={isEnglish ? 'Name' : '名称'}
              required
              hint={
                isEnglish
                  ? 'Start with a letter; up to 31 letters, numbers, dots, underscores or hyphens.'
                  : '以字母开头，最多 31 个字符，仅支持字母、数字、点、下划线和短横线。'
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
            <Field label={isEnglish ? 'Required Password Change Period (days)' : '要求的密码修改周期（天）'} required>
              <TextInput
                value={editor.expirationPeriod}
                maxLength={3}
                inputMode="numeric"
                spellCheck={false}
                disabled={saving}
                onChange={(event) => updateEditor({ expirationPeriod: event.target.value })}
              />
            </Field>
            <Field label={isEnglish ? 'Expiration Warning Period (days)' : '到期提醒周期（天）'} required>
              <TextInput
                value={editor.warningPeriod}
                maxLength={2}
                inputMode="numeric"
                spellCheck={false}
                disabled={saving}
                onChange={(event) => updateEditor({ warningPeriod: event.target.value })}
              />
            </Field>
            <Field label={isEnglish ? 'Post Expiration Admin Login Count' : '到期后管理员登录次数'} required>
              <TextInput
                value={editor.loginCount}
                maxLength={1}
                inputMode="numeric"
                spellCheck={false}
                disabled={saving}
                onChange={(event) => updateEditor({ loginCount: event.target.value })}
              />
            </Field>
            <Field label={isEnglish ? 'Post Expiration Grace Period (days)' : '到期后宽限期（天）'} required>
              <TextInput
                value={editor.gracePeriod}
                maxLength={2}
                inputMode="numeric"
                spellCheck={false}
                disabled={saving}
                onChange={(event) => updateEditor({ gracePeriod: event.target.value })}
              />
            </Field>
          </form>
        ) : null}
      </Modal>
    </div>
  )
}
