import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Copy,
  FileDown,
  Fingerprint,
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
  Textarea,
  TextInput
} from '../components/ui'
import './AuthenticationEnforcementPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const METHODS = ['no-captive-portal', 'browser-challenge', 'web-form'] as const

type Location = 'vsys' | 'shared'

interface AuthObjRow {
  key: string
  entry: XmlElement
  name: string
  location: Location
  method: string
  profile: string
  message: string
}

interface AuthObjEditor {
  isNew: boolean
  originalName: string
  originalLocation: Location
  name: string
  location: Location
  method: string
  profile: string
  message: string
  entry: XmlElement | null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function readObj(entry: XmlElement, location: Location): AuthObjRow {
  return {
    key: `${location}:${entry.attributes.name ?? ''}`,
    entry,
    name: entry.attributes.name ?? '',
    location,
    method: readText(entry, 'authentication-method', 'no-captive-portal'),
    profile: readText(entry, 'authentication-profile'),
    message: readText(entry, 'message')
  }
}

/** Update a known leaf tag in place, preserving attributes and unknown children. */
function setLeafText(parent: XmlElement, tag: string, value: string): void {
  const trimmed = value.trim()
  const existing = parent.children.find((child) => child.tag === tag)
  if (!trimmed) {
    if (!existing) return
    if (existing.children.length === 0 && Object.keys(existing.attributes).length === 0) {
      parent.children = parent.children.filter((child) => child !== existing)
    } else {
      existing.text = ''
    }
    return
  }
  if (existing) {
    existing.text = trimmed
    return
  }
  const node = emptyElement(tag)
  node.text = trimmed
  parent.children.push(node)
}

function applyObj(editor: AuthObjEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  setLeafText(entry, 'authentication-method', editor.method)
  setLeafText(entry, 'authentication-profile', editor.profile)
  setLeafText(entry, 'message', editor.message)
  return entry
}

function validName(value: string): boolean {
  return /^[A-Za-z0-9 ._-]{1,31}$/.test(value)
}

function withCurrent(current: string, options: readonly string[]): string[] {
  return [...new Set([...(current ? [current] : []), ...options])]
}

function withExtra(current: string, options: readonly string[]): string[] {
  return current && !options.includes(current) ? [...options, current] : [...options]
}

function entryXPath(base: string, name: string): string {
  return `${base}/entry[@name='${name.replace(/'/g, '&apos;')}']`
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

export function AuthenticationEnforcementPage(): JSX.Element {
  const { language, offline, notify, confirm, session } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const vsysBase = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/authentication-object`
  const sharedBase = '/config/shared/authentication-object'

  const [rowsAll, setRowsAll] = useState<AuthObjRow[]>([])
  const [profiles, setProfiles] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<AuthObjEditor | null>(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = useCallback((): void => {
    setReloadKey((value) => value + 1)
  }, [])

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
        const vsysSteps: PathStep[] = [
          { key: 'devices' },
          { key: 'entry', name: DEVICE_NAME },
          { key: 'vsys' },
          { key: 'entry', name: vsysName },
          { key: 'authentication-object' }
        ]
        const sharedSteps: PathStep[] = [
          { key: 'shared' },
          { key: 'authentication-object' }
        ]
        const [vsysResult, sharedResult, profilesResult] = await Promise.all([
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: vsysBase })).catch(
            emptyIfMissing
          ),
          unwrap(window.pa.executeRawApi({ action: 'get', xpath: sharedBase })).catch(
            emptyIfMissing
          ),
          unwrap(
            window.pa.executeRawApi({
              action: 'get',
              xpath: '/config/shared/authentication-profile'
            })
          ).catch(emptyIfMissing)
        ])
        if (cancelled) return
        const vsysNode = parseConfigResponse(vsysResult.raw, vsysSteps)
        const sharedNode = parseConfigResponse(sharedResult.raw, sharedSteps)
        const vsysRows = (vsysNode?.children ?? [])
          .filter(
            (child): child is XmlElement =>
              child.tag === 'entry' && Boolean(child.attributes.name)
          )
          .map((entry) => readObj(entry, 'vsys'))
        const sharedRows = (sharedNode?.children ?? [])
          .filter(
            (child): child is XmlElement =>
              child.tag === 'entry' && Boolean(child.attributes.name)
          )
          .map((entry) => readObj(entry, 'shared'))
        setRowsAll([...vsysRows, ...sharedRows])
        const profilesNode = parseConfigResponse(profilesResult.raw, [
          { key: 'shared' },
          { key: 'authentication-profile' }
        ])
        setProfiles(
          (profilesNode?.children ?? [])
            .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
            .map((child) => child.attributes.name ?? '')
            .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
        )
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) {
          setRowsAll([])
        } else {
          setError(messageOf(loadError))
          setRowsAll([])
          setProfiles([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [reloadKey, sharedBase, vsysBase, vsysName])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const sorted = [...rowsAll].sort(
      (left, right) =>
        left.name.localeCompare(right.name, undefined, { numeric: true }) ||
        left.location.localeCompare(right.location)
    )
    if (!needle) return sorted
    return sorted.filter((row) =>
      [row.name, row.location, row.method, row.profile, row.message]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
  }, [query, rowsAll])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(rows, query)

  const openCreate = (): void => {
    if (offline) return
    setEditor({
      isNew: true,
      originalName: '',
      originalLocation: 'vsys',
      name: '',
      location: 'vsys',
      method: 'no-captive-portal',
      profile: '',
      message: '',
      entry: null
    })
    setFormError('')
    setDirty(false)
  }

  const openEdit = (row: AuthObjRow): void => {
    if (offline) return
    setEditor({
      isNew: false,
      originalName: row.name,
      originalLocation: row.location,
      name: row.name,
      location: row.location,
      method: row.method,
      profile: row.profile,
      message: row.message,
      entry: cloneElement(row.entry)
    })
    setFormError('')
    setDirty(false)
  }

  const openClone = (row: AuthObjRow): void => {
    if (offline) return
    setEditor({
      isNew: true,
      originalName: '',
      originalLocation: 'vsys',
      name: uniqueCopyName(
        row.name,
        rowsAll.filter((item) => item.location === 'vsys').map((item) => item.name),
        31
      ),
      location: 'vsys',
      method: row.method,
      profile: row.profile,
      message: row.message,
      entry: null
    })
    setFormError('')
    setDirty(false)
  }

  const updateEditor = (patch: Partial<AuthObjEditor>): void => {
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
          ? 'Changes to this authentication enforcement object will be lost on close.'
          : '当前身份验证强制对象的修改尚未保存，关闭后会丢失。',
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
    setFormError('')
    if (!name) {
      setFormError(isEnglish ? 'Enter an object name.' : '请输入对象名称。')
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
    if (editor.isNew) {
      if (
        rowsAll.some(
          (row) =>
            row.location === editor.location &&
            row.name.toLowerCase() === name.toLowerCase()
        )
      ) {
        setFormError(
          isEnglish
            ? 'An object with this name already exists in this location.'
            : '该位置已存在同名对象。'
        )
        return
      }
    }
    if (editor.message.length > 3200) {
      setFormError(
        isEnglish ? 'Message can be up to 3200 characters.' : '消息最多 3200 个字符。'
      )
      return
    }
    setSaving(true)
    try {
      const entry = applyObj(editor)
      const base = editor.location === 'shared' ? sharedBase : vsysBase
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: base, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: entryXPath(base, editor.originalName),
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `Authentication enforcement “${name}” created (not yet committed).`
            : `已创建身份验证强制对象“${name}”（尚未提交）。`
          : isEnglish
            ? `Authentication enforcement “${name}” saved (not yet committed).`
            : `已保存身份验证强制对象“${name}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setDirty(false)
      reload()
    } catch (saveError) {
      setFormError(
        `${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`
      )
    } finally {
      setSaving(false)
    }
  }

  const removeRow = async (row: AuthObjRow): Promise<void> => {
    if (offline || busy) return
    const ok = await confirm({
      title: isEnglish
        ? 'Delete Authentication Enforcement'
        : '删除身份验证强制对象',
      message: isEnglish
        ? `Delete “${row.name}” (${row.location})?`
        : `确定删除“${row.name}”（${row.location}）吗？`,
      details: [
        isEnglish
          ? 'Deletion is written to the candidate configuration and takes effect after commit.'
          : '删除会写入候选配置，提交后生效。',
        isEnglish
          ? 'Deleting an object referenced by an authentication policy can break that policy.'
          : '删除被认证策略引用的对象可能导致该策略失效。'
      ],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    setBusy(true)
    try {
      const base = row.location === 'shared' ? sharedBase : vsysBase
      await unwrap(
        window.pa.executeRawApi({
          action: 'delete',
          xpath: entryXPath(base, row.name)
        })
      )
      notify(
        isEnglish
          ? `Authentication enforcement “${row.name}” deleted (not yet committed).`
          : `已删除身份验证强制对象“${row.name}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (deleteError) {
      notify(
        `${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`,
        'error'
      )
    } finally {
      setBusy(false)
    }
  }

  const exportCsv = (): void => {
    const header = isEnglish
      ? [
          'Name',
          'Location',
          'Authentication Method',
          'Authentication Profile',
          'Message'
        ]
      : ['名称', '位置', '身份验证方法', '身份验证配置文件', '消息']
    downloadCsv(
      'authentication-enforcement-objects.csv',
      header,
      rows.map((row) => [
        row.name,
        row.location,
        row.method,
        row.profile,
        row.message
      ])
    )
  }

  const title = editor
    ? editor.isNew
      ? isEnglish
        ? 'Add Authentication Enforcement'
        : '新建身份验证强制'
      : isEnglish
        ? `Edit “${editor.name}”`
        : `编辑身份验证强制“${editor.name}”`
    : ''

  return (
    <div className="page auth-enf-page">
      <PageHeader
        eyebrow={isEnglish ? 'Objects > Authentication' : '对象 > 身份验证'}
        title={isEnglish ? 'Authentication Enforcement' : '身份验证强制'}
        description={
          isEnglish
            ? 'Manage authentication enforcement objects in the vsys and shared scopes for authentication policies.'
            : '管理 vsys 与 shared 范围内的身份验证强制对象，供认证策略引用。'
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
              {isEnglish ? 'New Authentication Enforcement' : '新建身份验证强制'}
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
              ? 'Failed to load authentication enforcement objects: '
              : '身份验证强制对象读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link auth-enf-retry" onClick={reload}>
            {isEnglish ? 'Retry' : '重试'}
          </button>
        </Notice>
      ) : null}

      <section className="panel">
        <div className="panel-toolbar auth-enf-toolbar">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={
              isEnglish
                ? 'Search authentication enforcement objects...'
                : '搜索身份验证强制对象...'
            }
          />
          <div className="toolbar-meta auth-enf-toolbar-meta">
            {query ? (
              <Badge tone="blue">
                {isEnglish ? `${total} matched` : `筛选出 ${total} 条`}
              </Badge>
            ) : (
              <span>{isEnglish ? `${total} total` : `共 ${total} 条`}</span>
            )}
            <Button
              variant="secondary"
              icon={<FileDown size={15} />}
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
            icon={query ? <Search size={24} /> : <Fingerprint size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching authentication enforcement objects'
                  : '没有匹配的身份验证强制对象'
                : isEnglish
                  ? 'No authentication enforcement objects yet'
                  : '还没有身份验证强制对象'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create an object to present authentication challenges or messages to users.'
                  : '创建对象以向用户显示身份验证挑战或提示消息。'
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
                  {isEnglish ? 'New Authentication Enforcement' : '新建身份验证强制'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table auth-enf-table">
                <colgroup>
                  <col />
                  <col style={{ width: 120 }} />
                  <col style={{ width: 220 }} />
                  <col style={{ width: 240 }} />
                  <col style={{ width: 132 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Name' : '名称'}</th>
                    <th>{isEnglish ? 'Location' : '位置'}</th>
                    <th>{isEnglish ? 'Authentication Method' : '身份验证方法'}</th>
                    <th>{isEnglish ? 'Authentication Profile' : '身份验证配置文件'}</th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((row) => (
                    <tr key={row.key}>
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
                      <td>{row.location}</td>
                      <td>{row.method}</td>
                      <td>{row.profile || '—'}</td>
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
                            onClick={() => void removeRow(row)}
                            disabled={offline || loading || busy}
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
            <Pagination page={page} pageCount={pageCount} total={total} onChange={setPage} />
          </>
        )}
      </section>

      <Drawer
        open={editor !== null}
        title={title}
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={620}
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
                disabled={saving || offline || !editor.name.trim()}
                onClick={() => void save()}
              >
                {isEnglish ? 'Save' : '保存'}
              </Button>
            </>
          ) : undefined
        }
      >
        {editor ? (
          <div className="auth-enf-editor">
            <Field
              label={isEnglish ? 'Name' : '名称'}
              required
              hint={
                editor.isNew
                  ? isEnglish
                    ? 'Up to 31 letters, numbers, spaces, dots, underscores or hyphens.'
                    : '最多 31 个字符，支持字母、数字、空格、点、下划线和短横线。'
                  : isEnglish
                    ? 'The name cannot be changed after creation.'
                    : '创建后名称不可修改。'
              }
            >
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
            <Field label={isEnglish ? 'Authentication Method' : '身份验证方法'}>
              <SelectInput
                value={editor.method}
                onChange={(event) => updateEditor({ method: event.target.value })}
              >
                {withExtra(editor.method, METHODS).map((method) => (
                  <option key={method} value={method}>
                    {method}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label={isEnglish ? 'Authentication Profile' : '身份验证配置文件'}>
              <SelectInput
                value={editor.profile}
                onChange={(event) => updateEditor({ profile: event.target.value })}
              >
                <option value="">{isEnglish ? 'None' : '无'}</option>
                {withCurrent(editor.profile, profiles).map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label={isEnglish ? 'Message' : '消息'}>
              <Textarea
                value={editor.message}
                rows={4}
                maxLength={3200}
                spellCheck={false}
                onChange={(event) => updateEditor({ message: event.target.value })}
              />
            </Field>
            {editor.isNew ? (
              <Field
                label={isEnglish ? 'Location' : '位置'}
                hint={
                  isEnglish
                    ? 'Choose where the new object is stored.'
                    : '选择新对象的存储位置。'
                }
              >
                <SelectInput
                  value={editor.location}
                  onChange={(event) =>
                    updateEditor({ location: event.target.value as Location })
                  }
                >
                  <option value="vsys">{vsysName}</option>
                  <option value="shared">shared</option>
                </SelectInput>
              </Field>
            ) : null}
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
