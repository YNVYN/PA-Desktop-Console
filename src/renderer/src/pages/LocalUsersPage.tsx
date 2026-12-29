import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, FileDown, Pencil, Plus, RefreshCw, Search, Trash2, UserRound } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  emptyElement,
  escapeXmlText,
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

const BASE = '/config/shared/local-user-database/user'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'local-user-database' }, { key: 'user' }]

type LocalUserRow = {
  entry: XmlElement
  name: string
  enabled: boolean
  hasHash: boolean
}

type LocalUserEditor = {
  isNew: boolean
  originalName: string
  name: string
  mode: 'password' | 'hash'
  password: string
  confirm: string
  hash: string
  enabled: boolean
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readEnabled(entry: XmlElement): boolean {
  return (childOf(entry, 'disabled')?.text ?? '').trim().toLowerCase() !== 'yes'
}

/**
 * Ask the device to derive a PAN-OS password hash for a plaintext password.
 * The plaintext password is never stored in the configuration.
 */
export async function generatePanosPhash(username: string, password: string): Promise<string> {
  const command = `<request><password-hash><username>${escapeXmlText(username)}</username><password>${escapeXmlText(password)}</password></password-hash></request>`
  const result = await unwrap(window.pa.executeRawApi({ action: 'op', command }))
  const matches = result.raw.match(/(\$[0-9a-zA-Z]+\$[^<\s]+)/g)
  const phash = matches?.find((item) => item.split('$').length >= 4)
  if (!phash) {
    throw new Error('Device did not return a password hash (phash) / 设备未返回密码哈希（phash）')
  }
  return phash
}

function xpathName(name: string): string {
  return name.replace(/'/g, '&apos;')
}

function entryXPath(name: string): string {
  return `${BASE}/entry[@name='${xpathName(name)}']`
}

export function LocalUsersPage(): JSX.Element {
  const { language, offline, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [rows, setRows] = useState<LocalUserRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<LocalUserEditor | null>(null)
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
        const result = await unwrap(
          window.pa.executeRawApi({ action: 'get', xpath: BASE })
        ).catch((failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' }
          throw failure
        })
        if (cancelled) return
        const node = parseConfigResponse(result.raw, STEPS)
        const parsed = (node?.children ?? [])
          .filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((entry) => ({
            entry,
            name: entry.attributes.name ?? '',
            enabled: readEnabled(entry),
            hasHash: Boolean((childOf(entry, 'phash')?.text ?? '').trim())
          }))
        setRows(
          parsed.sort((left, right) =>
            left.name.localeCompare(right.name, isEnglish ? 'en' : 'zh-CN', { numeric: true })
          )
        )
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) {
          setRows([])
        } else {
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
  }, [isEnglish, reloadKey])

  const canEdit = !offline && !error
  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter(
      (row) =>
        !needle ||
        [row.name, row.enabled ? 'enabled yes 启用' : 'disabled no 禁用']
          .join(' ')
          .toLowerCase()
          .includes(needle)
    )
  }, [query, rows])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filteredRows, query)

  const openCreate = (): void => {
    if (!canEdit) return
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      mode: 'password',
      password: '',
      confirm: '',
      hash: '',
      enabled: true,
      entry: null
    })
    setEditorDirty(false)
    setFormError('')
  }

  const openEdit = (row: LocalUserRow): void => {
    if (!canEdit) return
    setEditor({
      isNew: false,
      originalName: row.name,
      name: row.name,
      mode: 'password',
      password: '',
      confirm: '',
      hash: '',
      enabled: row.enabled,
      entry: cloneElement(row.entry)
    })
    setEditorDirty(false)
    setFormError('')
  }

  const openClone = (row: LocalUserRow): void => {
    if (!canEdit) return
    setEditor({
      isNew: true,
      originalName: '',
      name: uniqueCopyName(row.name, rows.map((item) => item.name), 63),
      mode: 'password',
      password: '',
      confirm: '',
      hash: '',
      enabled: row.enabled,
      entry: null
    })
    setEditorDirty(false)
    setFormError('')
  }

  const updateEditor = (patch: Partial<LocalUserEditor>): void => {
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
          ? 'Changes to this local user will be lost on close.'
          : '当前本地用户的修改尚未保存，关闭后会丢失。',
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
      setFormError(isEnglish ? 'Enter a name.' : '请输入名称。')
      return
    }
    if (!/^[A-Za-z0-9._@-]{1,63}$/.test(name)) {
      setFormError(
        isEnglish
          ? 'Name may contain up to 63 letters, digits, dots, underscores, @ or hyphens.'
          : '名称最多 63 个字符，仅支持字母、数字、点、下划线、@ 和短横线。'
      )
      return
    }
    if (editor.isNew && rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'A local user with this name already exists.' : '已存在同名本地用户。')
      return
    }
    if (editor.mode === 'password') {
      if (editor.password !== editor.confirm) {
        setFormError(isEnglish ? 'The passwords do not match.' : '两次输入的密码不一致。')
        return
      }
      if (!editor.isNew && !editor.password) {
        // Keeping the existing password hash when the password fields are blank.
      } else if (!editor.password) {
        setFormError(isEnglish ? 'Enter a password.' : '请输入密码。')
        return
      }
    } else if (!editor.isNew && !editor.hash.trim()) {
      // Keeping the existing password hash when the hash field is blank.
    } else if (!editor.hash.trim()) {
      setFormError(isEnglish ? 'Enter a password hash.' : '请输入密码哈希。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      let phash: string | null = null
      if (editor.mode === 'password' && editor.password) {
        phash = await generatePanosPhash(name, editor.password)
      }
      if (editor.mode === 'hash' && editor.hash.trim()) phash = editor.hash.trim()
      const entry = editor.isNew
        ? emptyElement('entry', { name })
        : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
      entry.attributes.name = name
      if (phash) {
        entry.children = entry.children.filter((child) => child.tag !== 'phash')
        const hashNode = emptyElement('phash')
        hashNode.text = phash
        entry.children.push(hashNode)
      }
      entry.children = entry.children.filter((child) => child.tag !== 'disabled')
      if (!editor.enabled) {
        const disabled = emptyElement('disabled')
        disabled.text = 'yes'
        entry.children.push(disabled)
      }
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
            ? `Local user “${name}” created (not yet committed).`
            : `已创建本地用户“${name}”（尚未提交）。`
          : isEnglish
            ? `Local user “${name}” saved (not yet committed).`
            : `已保存本地用户“${name}”（尚未提交）。`,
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

  const remove = async (row: LocalUserRow): Promise<void> => {
    if (!canEdit) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Local User' : '删除本地用户',
      message: isEnglish
        ? `Delete local user “${row.name}”?`
        : `确定删除本地用户“${row.name}”吗？`,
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
          ? `Local user “${row.name}” deleted (not yet committed).`
          : `已删除本地用户“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Enabled']
    const lines = filteredRows.map((row) =>
      [row.name, 'shared', row.enabled ? 'Yes' : 'No']
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'local-users.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const submitEditor = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const hasExistingHash = Boolean((childOf(editor?.entry, 'phash')?.text ?? '').trim())
  const loadingState = loading && rows.length === 0 && !error

  return (
    <div className="page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Local User Database > Users' : '设备 > 本地用户数据库 > 用户'}
        title={isEnglish ? 'Local Users' : '本地用户'}
        description={
          isEnglish
            ? 'Local user accounts stored in the shared local user database.'
            : '共享本地用户数据库中的本地用户账号。'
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
              {isEnglish ? 'Add Local User' : '新建本地用户'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：本地用户编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load local users: ' : '本地用户读取失败：'}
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
            placeholder={isEnglish ? 'Search name or status...' : '搜索名称或启用状态...'}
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
            icon={query ? <Search size={24} /> : <UserRound size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching local users'
                  : '没有匹配的本地用户'
                : isEnglish
                  ? 'No local users yet'
                  : '还没有本地用户'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create local users, or import password hashes and enable or disable accounts.'
                  : '创建本地用户，或导入密码哈希并启用/禁用账号。'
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
                  {isEnglish ? 'Add Local User' : '新建本地用户'}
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
                    <th style={{ width: '40%' }}>{isEnglish ? 'Name' : '名称'}</th>
                    <th style={{ width: '20%' }}>{isEnglish ? 'Location' : '位置'}</th>
                    <th style={{ width: '18%' }}>{isEnglish ? 'Enabled' : '启用'}</th>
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
                      <td>
                        <Badge tone={row.enabled ? 'green' : 'neutral'}>
                          {row.enabled
                            ? isEnglish
                              ? 'Yes'
                              : '是'
                            : isEnglish
                              ? 'No'
                              : '否'}
                        </Badge>
                      </td>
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
                ? 'New Local User'
                : '新建本地用户'
              : isEnglish
                ? 'Edit Local User'
                : '编辑本地用户'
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
              form="local-user-editor-form"
              loading={saving}
              disabled={!editor || saving || !editor.name.trim() || !canEdit}
            >
              {isEnglish ? 'Save' : '保存'}
            </Button>
          </>
        }
      >
        {editor ? (
          <form id="local-user-editor-form" className="form-stack" onSubmit={submitEditor}>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <p className="modal-description">
              {isEnglish
                ? 'Passwords and hashes are write-only; existing secrets are never read back into this form.'
                : '密码与哈希均为只写字段，现有密钥不会回读到表单中。'}
            </p>
            <Field
              label={isEnglish ? 'Name' : '名称'}
              required
              hint={
                isEnglish
                  ? 'Up to 63 letters, digits, dots, underscores, @ or hyphens.'
                  : '最多 63 个字符，仅支持字母、数字、点、下划线、@ 和短横线。'
              }
            >
              <TextInput
                value={editor.name}
                disabled={!editor.isNew || saving}
                maxLength={63}
                spellCheck={false}
                autoComplete="off"
                autoFocus={editor.isNew}
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </Field>
            <Field label={isEnglish ? 'Mode' : '模式'}>
              <SelectInput
                value={editor.mode}
                disabled={saving}
                onChange={(event) =>
                  updateEditor({ mode: event.target.value as LocalUserEditor['mode'] })
                }
              >
                <option value="password">{isEnglish ? 'Password' : '密码'}</option>
                <option value="hash">{isEnglish ? 'Password Hash' : '密码哈希'}</option>
              </SelectInput>
            </Field>
            {editor.mode === 'password' ? (
              <>
                <Field
                  label={isEnglish ? 'Password' : '密码'}
                  required={editor.isNew}
                  hint={
                    !editor.isNew
                      ? isEnglish
                        ? 'Leave blank to keep the current password or hash.'
                        : '留空保持当前密码或哈希。'
                      : undefined
                  }
                >
                  <TextInput
                    type="password"
                    value={editor.password}
                    maxLength={255}
                    autoComplete="new-password"
                    disabled={saving}
                    placeholder={
                      editor.isNew
                        ? undefined
                        : isEnglish
                          ? 'Leave blank to keep current password'
                          : '留空保持当前密码'
                    }
                    onChange={(event) => updateEditor({ password: event.target.value })}
                  />
                </Field>
                <Field label={isEnglish ? 'Confirm Password' : '确认密码'} required={editor.isNew}>
                  <TextInput
                    type="password"
                    value={editor.confirm}
                    maxLength={255}
                    autoComplete="new-password"
                    disabled={saving}
                    onChange={(event) => updateEditor({ confirm: event.target.value })}
                  />
                </Field>
              </>
            ) : (
              <Field
                label={isEnglish ? 'Password Hash' : '密码哈希'}
                required={editor.isNew}
                hint={
                  !editor.isNew
                    ? isEnglish
                      ? 'Leave blank to keep the current hash.'
                      : '留空保持当前哈希。'
                    : undefined
                }
              >
                <TextInput
                  value={editor.hash}
                  spellCheck={false}
                  autoComplete="off"
                  disabled={saving}
                  placeholder={
                    editor.isNew
                      ? ''
                      : isEnglish
                        ? 'Leave blank to keep current hash'
                        : '留空保持当前哈希'
                  }
                  onChange={(event) => updateEditor({ hash: event.target.value })}
                />
              </Field>
            )}
            <Checkbox
              checked={editor.enabled}
              disabled={saving}
              label={isEnglish ? 'Enable' : '启用'}
              onChange={(event) => updateEditor({ enabled: event.target.checked })}
            />
            {hasExistingHash ? (
              <Notice tone="info">
                {isEnglish
                  ? 'A password hash is already stored for this user. It is not shown here.'
                  : '该用户已存储密码哈希，此处不会显示。'}
              </Notice>
            ) : null}
          </form>
        ) : null}
      </Modal>
    </div>
  )
}
