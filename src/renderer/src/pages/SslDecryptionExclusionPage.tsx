import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, FileDown, Pencil, Plus, RefreshCw, Slash, Check, Trash2 } from 'lucide-react'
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
  SkeletonRows,
  TextInput
} from '../components/ui'
import './SslDecryptionExclusionPage.css'

const BASE = '/config/shared/ssl-decrypt/ssl-exclude-cert'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'ssl-decrypt' }, { key: 'ssl-exclude-cert' }]

interface ExclusionRow {
  key: string
  name: string
  entry: XmlElement
  description: string
  exclude: boolean
}

interface ExclusionEditor {
  isNew: boolean
  originalName: string
  name: string
  description: string
  exclude: boolean
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function textOf(parent: XmlElement | null | undefined, tag: string): string {
  return childOf(parent, tag)?.text?.trim() ?? ''
}

function boolOf(parent: XmlElement | null | undefined, tag: string, fallback: boolean): boolean {
  const value = childOf(parent, tag)?.text?.trim().toLowerCase()
  if (!value) return fallback
  return value === 'yes' || value === 'true'
}

function setText(parent: XmlElement, tag: string, value: string): void {
  parent.children = parent.children.filter((child) => child.tag !== tag)
  const trimmed = value.trim()
  if (!trimmed) return
  const child = emptyElement(tag)
  child.text = trimmed
  parent.children.push(child)
}

function readExclusion(entry: XmlElement): { description: string; exclude: boolean } {
  return { description: textOf(entry, 'description'), exclude: boolOf(entry, 'exclude', false) }
}

function applyExclusion(editor: ExclusionEditor): XmlElement {
  const name = editor.name.trim()
  const entry = editor.entry ? cloneElement(editor.entry) : emptyElement('entry', { name })
  entry.attributes = { ...entry.attributes, name }
  setText(entry, 'description', editor.description)
  setText(entry, 'exclude', editor.exclude ? 'yes' : 'no')
  return entry
}

function validateExclusion(editor: ExclusionEditor, isEnglish: boolean, allNames: string[]): string {
  const name = editor.name.trim()
  if (!name) return isEnglish ? 'Hostname is required.' : '主机名为必填项。'
  if (name.length > 255) return isEnglish ? 'Hostname must be at most 255 characters.' : '主机名最多 255 个字符。'
  if (allNames.some((existing) => existing === name && (editor.isNew || name !== editor.originalName))) {
    return isEnglish
      ? `An SSL decryption exclusion for “${name}” already exists.`
      : `已存在“${name}”的 SSL 解密排除条目。`
  }
  if (editor.description.length > 512) {
    return isEnglish ? 'Description must be at most 512 characters.' : '描述最多 512 个字符。'
  }
  return ''
}

function isNamedEntry(child: XmlElement): child is XmlElement {
  return child.tag === 'entry' && Boolean(child.attributes.name)
}

export function SslDecryptionExclusionPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<ExclusionEditor | null>(null)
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
        const result = await unwrap(
          window.pa.executeRawApi({ action: 'get', xpath: BASE })
        ).catch(emptyIfMissing)
        if (cancelled) return
        setEntries(
          (parseConfigResponse(result.raw, STEPS)?.children ?? []).filter(isNamedEntry)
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

  const rows = useMemo<ExclusionRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return [...entries]
      .sort((left, right) =>
        (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true })
      )
      .map((entry) => {
        const name = entry.attributes.name ?? ''
        return { key: name, name, entry, ...readExclusion(entry) }
      })
      .filter(
        (row) =>
          !needle ||
          [row.name, row.description, isEnglish ? 'shared' : '共享'].join(' ').toLowerCase().includes(needle)
      )
  }, [entries, query, isEnglish])

  const selectedEntries = useMemo(
    () => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')),
    [entries, selectedKeys]
  )
  const allFilteredSelected = rows.length > 0 && rows.every((row) => selectedKeys.includes(row.key))

  const setAllSelected = (checked: boolean): void => {
    const visible = rows.map((row) => row.key)
    setSelectedKeys((current) =>
      checked ? [...new Set([...current, ...visible])] : current.filter((key) => !visible.includes(key))
    )
  }

  const setRowSelected = (key: string, checked: boolean): void => {
    setSelectedKeys((current) =>
      checked ? [...new Set([...current, key])] : current.filter((item) => item !== key)
    )
  }

  const openCreate = (): void => {
    if (offline) return
    setEditor({ isNew: true, originalName: '', name: '', description: '', exclude: false, entry: null })
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({
      isNew: false,
      originalName: name,
      name,
      ...readExclusion(entry),
      entry: cloneElement(entry)
    })
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }

  const updateEditor = (patch: Partial<ExclusionEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const validationError = validateExclusion(
      editor,
      isEnglish,
      entries.map((entry) => entry.attributes.name ?? '')
    )
    if (validationError) {
      setFormError(validationError)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyExclusion(editor)
      await unwrap(
        window.pa.executeRawApi(
          editor.isNew
            ? { action: 'set', xpath: BASE, element: serializeElement(entry) }
            : {
                action: 'edit',
                xpath: `${BASE}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`,
                element: serializeElement(entry)
              }
        )
      )
      notify(
        editor.isNew
          ? isEnglish
            ? `SSL decryption exclusion “${editor.name.trim()}” created (not yet committed).`
            : `已创建 SSL 解密排除“${editor.name.trim()}”（尚未提交）。`
          : isEnglish
            ? `SSL decryption exclusion “${editor.name.trim()}” saved (not yet committed).`
            : `已保存 SSL 解密排除“${editor.name.trim()}”（尚未提交）。`,
        'success'
      )
      setEditor(null)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const deleteEntries = async (targets: XmlElement[]): Promise<void> => {
    if (offline || targets.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete SSL Decryption Exclusion' : '删除 SSL 解密排除',
      message:
        targets.length === 1
          ? isEnglish
            ? `Delete exclusion “${targets[0].attributes.name}”?`
            : `确定删除排除条目“${targets[0].attributes.name}”吗？`
          : isEnglish
            ? `Delete ${targets.length} selected exclusions?`
            : `确定删除选中的 ${targets.length} 个排除条目吗？`,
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
            xpath: `${BASE}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']`
          })
        )
      }
      notify(
        isEnglish ? 'SSL decryption exclusion deleted (not yet committed).' : '已删除 SSL 解密排除（尚未提交）。',
        'success'
      )
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const cloneSelected = async (): Promise<void> => {
    if (offline || selectedEntries.length !== 1) return
    const source = selectedEntries[0]
    const sourceName = source.attributes.name ?? ''
    const copyName = uniqueCopyName(
      sourceName,
      entries.map((entry) => entry.attributes.name ?? ''),
      255
    )
    try {
      const copy = cloneElement(source)
      copy.attributes.name = copyName
      await unwrap(window.pa.executeRawApi({ action: 'set', xpath: BASE, element: serializeElement(copy) }))
      notify(
        isEnglish
          ? `Exclusion cloned to “${copyName}” (not yet committed).`
          : `已克隆排除条目为“${copyName}”（尚未提交）。`,
        'success'
      )
      reload()
    } catch (cloneError) {
      notify(`${isEnglish ? 'Clone failed: ' : '克隆失败：'}${messageOf(cloneError)}`, 'error')
    }
  }

  const setSelectedExcluded = async (excluded: boolean): Promise<void> => {
    if (offline || selectedEntries.length === 0) return
    try {
      for (const entry of selectedEntries) {
        const updated = cloneElement(entry)
        setText(updated, 'exclude', excluded ? 'yes' : 'no')
        await unwrap(
          window.pa.executeRawApi({
            action: 'edit',
            xpath: `${BASE}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']`,
            element: serializeElement(updated)
          })
        )
      }
      notify(
        excluded
          ? isEnglish
            ? 'Selected entries are now excluded from decryption (not yet committed).'
            : '所选条目已设置为从解密中排除（尚未提交）。'
          : isEnglish
            ? 'Selected entries are no longer excluded from decryption (not yet committed).'
            : '所选条目已取消从解密中排除（尚未提交）。',
        'success'
      )
      reload()
    } catch (toggleError) {
      notify(`${isEnglish ? 'Update failed: ' : '更新失败：'}${messageOf(toggleError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Hostname', 'Location', 'Description', 'Exclude from Decryption']
    const lines = rows.map((row) =>
      [row.name, isEnglish ? 'Shared' : '共享', row.description, row.exclude ? 'yes' : 'no']
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    downloadTextFile(
      'ssl-decryption-exclusions.csv',
      [header.join(','), ...lines].join('\r\n'),
      'text/csv;charset=utf-8'
    )
  }

  const loadingState = loading && entries.length === 0 && !error

  return (
    <div className="page ssl-exclusion-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Certificate Management' : '设备 > 证书管理'}
        title={isEnglish ? 'SSL Decryption Exclusion' : 'SSL 解密排除'}
        description={
          isEnglish
            ? 'Exclude specific hostnames from SSL/TLS decryption.'
            : '将特定主机名从 SSL/TLS 解密中排除。'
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
              {isEnglish ? 'Add' : '添加'}
            </Button>
          </>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：SSL 解密排除编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load SSL decryption exclusions: ' : 'SSL 解密排除读取失败：'}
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
              isEnglish ? 'Search SSL decryption exclusions...' : '搜索 SSL 解密排除...'
            }
          />
          <div className="toolbar-meta">
            <span>{isEnglish ? `${rows.length} exclusion(s)` : `共 ${rows.length} 条`}</span>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Plus size={26} />}
            title={
              query
                ? isEnglish
                  ? 'No matching exclusions'
                  : '没有匹配的排除条目'
                : isEnglish
                  ? 'No SSL decryption exclusions'
                  : '尚无 SSL 解密排除条目'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Add a hostname to exclude it from SSL/TLS decryption.'
                  : '添加主机名以将其从 SSL/TLS 解密中排除。'
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>{isEnglish ? 'Clear search' : '清除搜索'}</Button>
              ) : (
                <Button
                  variant="primary"
                  icon={<Plus size={16} />}
                  onClick={openCreate}
                  disabled={offline || loading}
                >
                  {isEnglish ? 'Add' : '添加'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="ssl-exclusion-selection-bar">
              <span>
                {isEnglish ? `${selectedEntries.length} selected` : `已选择 ${selectedEntries.length} 项`}
              </span>
              <div className="ssl-exclusion-selection-actions">
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Copy size={14} />}
                  onClick={() => void cloneSelected()}
                  disabled={offline || selectedEntries.length !== 1}
                >
                  {isEnglish ? 'Clone' : '克隆'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Check size={14} />}
                  onClick={() => void setSelectedExcluded(true)}
                  disabled={offline || selectedEntries.length === 0}
                >
                  {isEnglish ? 'Enable' : '启用'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Slash size={14} />}
                  onClick={() => void setSelectedExcluded(false)}
                  disabled={offline || selectedEntries.length === 0}
                >
                  {isEnglish ? 'Disable' : '停用'}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  icon={<Trash2 size={14} />}
                  onClick={() => void deleteEntries(selectedEntries)}
                  disabled={offline || selectedEntries.length === 0}
                >
                  {isEnglish ? 'Delete' : '删除'}
                </Button>
                <Button size="sm" variant="ghost" icon={<FileDown size={14} />} onClick={exportCsv}>
                  PDF/CSV
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<RefreshCw size={14} />}
                  onClick={() =>
                    notify(
                      isEnglish
                        ? 'The local exclusion cache is populated by the device runtime. Use the original Web UI to inspect it on this release.'
                        : '本地排除缓存由设备运行期生成；当前版本请在原版 Web UI 中查看。',
                      'info'
                    )
                  }
                >
                  {isEnglish ? 'Show Local Exclusion Cache' : '显示本地排除缓存'}
                </Button>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 42 }}>
                      <Checkbox
                        checked={allFilteredSelected}
                        onChange={(event) => setAllSelected(event.target.checked)}
                        disabled={offline || loading}
                        aria-label={
                          isEnglish ? 'Select all SSL decryption exclusions' : '全选 SSL 解密排除'
                        }
                      />
                    </th>
                    <th style={{ width: '28%' }}>{isEnglish ? 'Hostname' : '主机名'}</th>
                    <th style={{ width: '11%' }}>{isEnglish ? 'Location' : '位置'}</th>
                    <th>{isEnglish ? 'Description' : '描述'}</th>
                    <th style={{ width: '15%' }}>
                      {isEnglish ? 'Exclude from Decryption' : '从解密中排除'}
                    </th>
                    <th className="col-actions">{isEnglish ? 'Actions' : '操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <Checkbox
                          checked={selectedKeys.includes(row.key)}
                          onChange={(event) => setRowSelected(row.key, event.target.checked)}
                          disabled={offline || loading}
                          aria-label={isEnglish ? `Select ${row.name}` : `选择 ${row.name}`}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="link-cell"
                          onClick={() => openEdit(row.entry)}
                          disabled={loading}
                        >
                          {row.name}
                        </button>
                      </td>
                      <td>{isEnglish ? 'Shared' : '共享'}</td>
                      <td>{row.description || '—'}</td>
                      <td>
                        <Checkbox
                          checked={row.exclude}
                          readOnly
                          disabled
                          aria-label={isEnglish ? 'Exclude from decryption' : '从解密中排除'}
                        />
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <IconButton
                            label={isEnglish ? `Edit ${row.name}` : `编辑 ${row.name}`}
                            onClick={() => openEdit(row.entry)}
                            disabled={loading}
                          >
                            <Pencil size={15} />
                          </IconButton>
                          <IconButton
                            label={isEnglish ? `Delete ${row.name}` : `删除 ${row.name}`}
                            tone="danger"
                            onClick={() => void deleteEntries([row.entry])}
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

      <Drawer
        open={editor !== null}
        title={
          editor
            ? editor.isNew
              ? isEnglish
                ? 'Add SSL Decryption Exclusion'
                : '添加 SSL 解密排除'
              : isEnglish
                ? `Edit “${editor.name}”`
                : `编辑 SSL 解密排除“${editor.name}”`
            : ''
        }
        description={
          isEnglish
            ? 'Changes are written to the candidate configuration and take effect after commit.'
            : '保存后写入候选配置，提交后生效。'
        }
        width={560}
        onClose={closeEditor}
        footer={
          editor ? (
            <div className="ssl-exclusion-footer">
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
                {isEnglish ? 'Save Exclusion' : '保存排除条目'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {editor ? (
          <div className="ssl-exclusion-editor">
            <Field
              label={isEnglish ? 'Hostname' : '主机名'}
              required
              hint={isEnglish ? 'Up to 255 characters.' : '最多 255 个字符。'}
            >
              <TextInput
                value={editor.name}
                disabled={!editor.isNew}
                maxLength={255}
                spellCheck={false}
                autoComplete="off"
                aria-label={isEnglish ? 'Hostname' : '主机名'}
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </Field>
            <Field label={isEnglish ? 'Description' : '描述'}>
              <TextInput
                value={editor.description}
                maxLength={512}
                spellCheck={false}
                aria-label={isEnglish ? 'Description' : '描述'}
                onChange={(event) => updateEditor({ description: event.target.value })}
              />
            </Field>
            <Field
              label={isEnglish ? 'Exclude' : '排除'}
              hint={
                isEnglish
                  ? 'Check to exclude this entry from decryption.'
                  : '勾选后该条目将从解密中排除。'
              }
            >
              <Checkbox
                checked={editor.exclude}
                label={isEnglish ? 'Exclude' : '排除'}
                onChange={(event) => updateEditor({ exclude: event.target.checked })}
              />
            </Field>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
