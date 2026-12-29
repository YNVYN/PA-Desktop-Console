import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleMinus,
  Copy,
  FileDown,
  PanelsTopLeft,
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
import './ClientlessAppsPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const MAX_NAME = 31

type ClientlessRow = {
  entry: XmlElement
  name: string
  homeUrl: string
  description: string
  icon: string
}

type ClientlessEditor = {
  isNew: boolean
  originalName: string
  name: string
  homeUrl: string
  description: string
  icon: string
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readText(parent: XmlElement | null | undefined, tag: string, fallback = ''): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() || fallback
}

function setLeaf(parent: XmlElement, tag: string, value: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  if (value) {
    const node = emptyElement(tag)
    node.text = value
    parent.children.push(node)
  }
}

function readRow(entry: XmlElement): ClientlessRow {
  return {
    entry,
    name: entry.attributes.name ?? '',
    homeUrl: readText(entry, 'application-home-url'),
    description: readText(entry, 'description'),
    icon: readText(entry, 'app-icon')
  }
}

function escapePredicate(value: string): string {
  return value.replace(/'/g, '&apos;')
}

export function ClientlessAppsPage(): JSX.Element {
  const { offline, language, session, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/global-protect/clientless-app`
  const steps = useMemo<PathStep[]>(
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

  const [rows, setRows] = useState<ClientlessRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<ClientlessEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [cloning, setCloning] = useState(false)

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const configuration = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: baseXPath }))
        if (cancelled) return
        const node = parseConfigResponse(configuration.raw, steps)
        setRows(
          (node?.children ?? [])
            .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
            .map(readRow)
            .sort((left, right) =>
              left.name.localeCompare(right.name, undefined, { numeric: true })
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
  }, [baseXPath, steps, reloadKey])

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter(
      (row) =>
        !needle ||
        [row.name, row.homeUrl, row.description].join(' ').toLowerCase().includes(needle)
    )
  }, [query, rows])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filteredRows, query)

  const openCreate = (): void => {
    if (offline) return
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      homeUrl: '',
      description: '',
      icon: '',
      entry: null
    })
    setFormError('')
  }

  const openEdit = (row: ClientlessRow): void => {
    if (offline) return
    setEditor({
      isNew: false,
      originalName: row.name,
      name: row.name,
      homeUrl: row.homeUrl,
      description: row.description,
      icon: row.icon,
      entry: cloneElement(row.entry)
    })
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }

  const updateEditor = (patch: Partial<ClientlessEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const applyEditor = (draft: ClientlessEditor): XmlElement => {
    const updated = draft.isNew
      ? emptyElement('entry', { name: draft.name.trim() })
      : cloneElement(draft.entry ?? emptyElement('entry', { name: draft.originalName }))
    updated.attributes.name = draft.name.trim()
    setLeaf(updated, 'application-home-url', draft.homeUrl.trim())
    setLeaf(updated, 'description', draft.description.trim())
    setLeaf(updated, 'app-icon', draft.icon.trim())
    return updated
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    const homeUrl = editor.homeUrl.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter an application name.' : '请输入应用名称。')
      return
    }
    if (name.length > MAX_NAME) {
      setFormError(
        isEnglish
          ? 'The application name can be up to 31 characters.'
          : '应用名称最多 31 个字符。'
      )
      return
    }
    if (editor.isNew && rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(
        isEnglish ? 'An application with this name already exists.' : '已存在同名应用。'
      )
      return
    }
    if (!homeUrl) {
      setFormError(
        isEnglish ? 'Enter the application home URL.' : '请输入应用主页 URL。'
      )
      return
    }
    if (homeUrl.length > 255) {
      setFormError(
        isEnglish
          ? 'The application home URL can be up to 255 characters.'
          : '应用主页 URL 最多 255 个字符。'
      )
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
        editor.isNew
          ? isEnglish
            ? `Clientless application “${name}” created (not yet committed).`
            : `已创建无客户端应用“${name}”（尚未提交）。`
          : isEnglish
            ? `Clientless application “${name}” saved (not yet committed).`
            : `已保存无客户端应用“${name}”（尚未提交）。`,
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

  const deleteRow = async (row: ClientlessRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Clientless Application' : '删除无客户端应用',
      message: isEnglish
        ? `Delete clientless application “${row.name}”?`
        : `确定删除无客户端应用“${row.name}”吗？`,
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
          ? `Clientless application “${row.name}” deleted (not yet committed).`
          : `已删除无客户端应用“${row.name}”（尚未提交）。`,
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

  const cloneRow = async (row: ClientlessRow): Promise<void> => {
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
    const header = ['Name', 'Location', 'Application URL', 'Description']
    const lines = rows.map((row) =>
      [row.name, vsysName, row.homeUrl, row.description]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'clientless-apps.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const submitEditor = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const loadingState = loading && rows.length === 0 && !error

  return (
    <div className="page gp-clientless-page">
      <PageHeader
        eyebrow={isEnglish ? 'Network > GlobalProtect > Clientless Apps' : '网络 > GlobalProtect > 无客户端应用'}
        title={isEnglish ? 'Clientless Apps' : '无客户端应用'}
        description={
          isEnglish
            ? 'Clientless applications and their home URLs for GlobalProtect portals. Changes are written to the candidate configuration.'
            : 'GlobalProtect 门户使用的无客户端应用及其主页 URL。修改写入候选配置。'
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
              {isEnglish ? 'Add Application' : '添加应用'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish
            ? 'Offline: editing is disabled.'
            : '当前离线：无客户端应用编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish
              ? 'Failed to load clientless applications: '
              : '无客户端应用读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link gp-clientless-retry" onClick={reload}>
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
              isEnglish
                ? 'Search name, URL or description...'
                : '搜索名称、URL 或描述...'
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
            icon={query ? <Search size={24} /> : <PanelsTopLeft size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching clientless applications'
                  : '没有匹配的无客户端应用'
                : isEnglish
                  ? 'No clientless applications yet'
                  : '还没有无客户端应用'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Add an application home URL and optional description or icon.'
                  : '添加应用主页 URL，并可设置描述或图标。'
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
                  {isEnglish ? 'Add Application' : '添加应用'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table gp-clientless-table">
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Name' : '名称'}</th>
                    <th>{isEnglish ? 'Location' : '位置'}</th>
                    <th>{isEnglish ? 'Application URL' : '应用 URL'}</th>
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
                      <td className="gp-clientless-url-cell">{row.homeUrl || '—'}</td>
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
                ? 'Add Clientless Application'
                : '添加无客户端应用'
              : isEnglish
                ? 'Edit Clientless Application'
                : '编辑无客户端应用'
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
              form="gp-clientless-form"
              loading={saving}
              disabled={!editor || saving || offline}
            >
              {isEnglish ? 'Save' : '保存'}
            </Button>
          </>
        }
      >
        {editor ? (
          <form id="gp-clientless-form" className="form-stack" onSubmit={submitEditor}>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <Field label={isEnglish ? 'Name' : '名称'} required htmlFor="gp-clientless-name">
              <TextInput
                id="gp-clientless-name"
                value={editor.name}
                disabled={!editor.isNew || saving}
                maxLength={MAX_NAME}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </Field>
            <Field
              label={isEnglish ? 'Application Home URL' : '应用主页 URL'}
              required
              htmlFor="gp-clientless-url"
            >
              <TextInput
                id="gp-clientless-url"
                value={editor.homeUrl}
                maxLength={255}
                spellCheck={false}
                autoComplete="off"
                placeholder="https://"
                disabled={saving}
                onChange={(event) => updateEditor({ homeUrl: event.target.value })}
              />
            </Field>
            <Field
              label={isEnglish ? 'Application Description' : '应用描述'}
              htmlFor="gp-clientless-description"
            >
              <TextInput
                id="gp-clientless-description"
                value={editor.description}
                maxLength={1023}
                spellCheck={false}
                disabled={saving}
                onChange={(event) => updateEditor({ description: event.target.value })}
              />
            </Field>
            <Field
              label={isEnglish ? 'Application Icon' : '应用图标'}
              htmlFor="gp-clientless-icon"
            >
              <div className="gp-clientless-icon-row">
                <TextInput
                  id="gp-clientless-icon"
                  value={editor.icon}
                  maxLength={180000}
                  spellCheck={false}
                  placeholder={isEnglish ? 'None' : '无'}
                  disabled={saving}
                  onChange={(event) => updateEditor({ icon: event.target.value })}
                />
                {editor.icon ? (
                  <IconButton
                    label={isEnglish ? 'Clear icon' : '清除图标'}
                    onClick={() => updateEditor({ icon: '' })}
                    disabled={saving}
                  >
                    <CircleMinus size={15} />
                  </IconButton>
                ) : null}
              </div>
            </Field>
          </form>
        ) : null}
      </Modal>
    </div>
  )
}
