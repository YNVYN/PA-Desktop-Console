import type { FormEvent, JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CircleMinus,
  CirclePlus,
  Copy,
  FileDown,
  LockKeyhole,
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
  SelectInput,
  SkeletonRows,
  TextInput
} from '../components/ui'
import './GpAppIpsecCryptoPage.css'

const DEVICE_NAME = 'localhost.localdomain'
const MAX_NAME = 31
const GP_CRYPTO_BASE = `/config/devices/entry[@name='${DEVICE_NAME}']/network/ike/crypto-profiles/global-protect-app-crypto-profiles`
const ENCRYPTION_OPTIONS = ['aes-128-cbc', 'aes-128-gcm', 'aes-256-gcm']
const GP_CRYPTO_STEPS: PathStep[] = [
  { key: 'devices' },
  { key: 'entry', name: DEVICE_NAME },
  { key: 'network' },
  { key: 'ike' },
  { key: 'crypto-profiles' },
  { key: 'global-protect-app-crypto-profiles' }
]

interface GpCryptoRow {
  entry: XmlElement
  name: string
  encryption: string[]
  authentication: string[]
}

interface GpCryptoEditor {
  isNew: boolean
  originalName: string
  name: string
  encryption: string[]
  authentication: string[]
  entry: XmlElement | null
}

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}

function readMembers(parent: XmlElement | null | undefined, tag: string): string[] {
  return (childOf(parent, tag)?.children ?? [])
    .filter((child) => child.tag === 'member')
    .map((child) => child.text?.trim() ?? '')
    .filter(Boolean)
}

function readRow(entry: XmlElement): GpCryptoRow {
  return {
    entry,
    name: entry.attributes.name ?? '',
    encryption: readMembers(entry, 'encryption'),
    authentication: readMembers(entry, 'authentication')
  }
}

function escapePredicate(value: string): string {
  return value.replace(/'/g, '&apos;')
}

function buildMembers(existing: XmlElement | null, tag: string, values: string[]): XmlElement {
  const node = existing ? cloneElement(existing) : emptyElement(tag)
  node.children = node.children.filter((child) => child.tag !== 'member')
  for (const value of values) {
    const member = emptyElement('member')
    member.text = value
    node.children.push(member)
  }
  return node
}

export function GpAppIpsecCryptoPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [rows, setRows] = useState<GpCryptoRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<GpCryptoEditor | null>(null)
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
        const result = await unwrap(
          window.pa.executeRawApi({ action: 'get', xpath: GP_CRYPTO_BASE })
        )
        if (cancelled) return
        const node = parseConfigResponse(result.raw, GP_CRYPTO_STEPS)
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
  }, [reloadKey])

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter(
      (row) =>
        !needle ||
        [row.name, row.encryption.join(' '), row.authentication.join(' ')]
          .join(' ')
          .toLowerCase()
          .includes(needle)
    )
  }, [query, rows])
  const { page, setPage, pageCount, pageItems, total } = usePagedList(filteredRows, query)

  const openCreate = (): void => {
    if (offline) return
    setEditor({
      isNew: true,
      originalName: '',
      name: '',
      encryption: [],
      authentication: ['sha1'],
      entry: null
    })
    setFormError('')
  }

  const openEdit = (row: GpCryptoRow): void => {
    if (offline) return
    setEditor({
      isNew: false,
      originalName: row.name,
      name: row.name,
      encryption: [...row.encryption],
      authentication: row.authentication.length > 0 ? [...row.authentication] : ['sha1'],
      entry: cloneElement(row.entry)
    })
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }

  const updateEditor = (patch: Partial<GpCryptoEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const addEncryption = (): void => {
    if (!editor) return
    const nextValue = ENCRYPTION_OPTIONS.find((item) => !editor.encryption.includes(item))
    if (!nextValue) return
    updateEditor({ encryption: [...editor.encryption, nextValue] })
  }

  const updateEncryption = (index: number, value: string): void => {
    if (!editor) return
    updateEditor({
      encryption: editor.encryption.map((item, itemIndex) =>
        itemIndex === index ? value : item
      )
    })
  }

  const removeEncryption = (index: number): void => {
    if (!editor) return
    updateEditor({ encryption: editor.encryption.filter((_, itemIndex) => itemIndex !== index) })
  }

  const moveEncryption = (index: number, delta: -1 | 1): void => {
    if (!editor) return
    const target = index + delta
    if (target < 0 || target >= editor.encryption.length) return
    const next = [...editor.encryption]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    updateEditor({ encryption: next })
  }

  const applyEditor = (draft: GpCryptoEditor): XmlElement => {
    const updated = draft.isNew
      ? emptyElement('entry', { name: draft.name.trim() })
      : cloneElement(draft.entry ?? emptyElement('entry', { name: draft.originalName }))
    updated.attributes.name = draft.name.trim()
    const existingEncryption = childOf(updated, 'encryption')
    const existingAuthentication = childOf(updated, 'authentication')
    updated.children = updated.children.filter(
      (child) => child.tag !== 'encryption' && child.tag !== 'authentication'
    )
    const hasUnknownEncryption = Boolean(
      existingEncryption?.children.some((child) => child.tag !== 'member') ||
        (existingEncryption && Object.keys(existingEncryption.attributes).length > 0)
    )
    if (draft.encryption.length > 0 || hasUnknownEncryption) {
      updated.children.push(buildMembers(existingEncryption, 'encryption', draft.encryption))
    }
    updated.children.push(
      buildMembers(
        existingAuthentication,
        'authentication',
        draft.authentication.length > 0 ? draft.authentication : ['sha1']
      )
    )
    return updated
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    if (!name) {
      setFormError(isEnglish ? 'Enter a profile name.' : '请输入配置文件名称。')
      return
    }
    if (name.length > MAX_NAME) {
      setFormError(
        isEnglish
          ? `The profile name can be up to ${MAX_NAME} characters.`
          : `配置文件名称最多 ${MAX_NAME} 个字符。`
      )
      return
    }
    if (!/^[a-zA-Z][0-9a-zA-Z._-]*$/.test(name)) {
      setFormError(
        isEnglish
          ? 'The profile name must start with a letter and use only letters, digits, dots, underscores, or hyphens.'
          : '配置文件名称必须以字母开头，且只能包含字母、数字、点、下划线或连字符。'
      )
      return
    }
    if (editor.isNew && rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(
        isEnglish
          ? 'A profile with this name already exists.'
          : '已存在同名的配置文件。'
      )
      return
    }
    if (editor.encryption.length === 0) {
      setFormError(
        isEnglish
          ? 'Add at least one encryption algorithm.'
          : '请至少添加一种加密算法。'
      )
      return
    }
    if (new Set(editor.encryption).size !== editor.encryption.length) {
      setFormError(
        isEnglish
          ? 'The same encryption algorithm cannot be selected twice.'
          : '同一种加密算法不能重复选择。'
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
            ? { action: 'set', xpath: GP_CRYPTO_BASE, element: serializeElement(updated) }
            : {
                action: 'edit',
                xpath: `${GP_CRYPTO_BASE}/entry[@name='${escapePredicate(editor.originalName)}']`,
                element: serializeElement(updated)
              }
        )
      )
      notify(
        isEnglish
          ? `GlobalProtect IPSec Crypto profile “${name}” saved (not yet committed).`
          : `已保存 GlobalProtect IPSec 加密配置文件“${name}”（尚未提交）。`,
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

  const deleteRow = async (row: GpCryptoRow): Promise<void> => {
    if (offline) return
    const ok = await confirm({
      title: isEnglish
        ? 'Delete GlobalProtect IPSec Crypto Profile'
        : '删除 GlobalProtect IPSec 加密配置文件',
      message: isEnglish
        ? `Delete profile “${row.name}”?`
        : `确定删除配置文件“${row.name}”吗？`,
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
          xpath: `${GP_CRYPTO_BASE}/entry[@name='${escapePredicate(row.name)}']`
        })
      )
      notify(
        isEnglish
          ? `Profile “${row.name}” deleted (not yet committed).`
          : `已删除配置文件“${row.name}”（尚未提交）。`,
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

  const cloneRow = async (row: GpCryptoRow): Promise<void> => {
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
          xpath: GP_CRYPTO_BASE,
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
    const header = ['Name', 'Encryption', 'Authentication']
    const lines = rows.map((row) =>
      [row.name, row.encryption.join('; '), row.authentication.join('; ')]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(',')
    )
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'global-protect-ipsec-crypto.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const submitEditor = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    void save()
  }

  const loadingState = loading && rows.length === 0 && !error
  const allEncryptionSelected = Boolean(
    editor && ENCRYPTION_OPTIONS.every((item) => editor.encryption.includes(item))
  )

  return (
    <div className="page gp-crypto-page">
      <PageHeader
        eyebrow={
          isEnglish
            ? 'Network > Network Profiles > GlobalProtect IPSec Crypto'
            : '网络 > 网络配置文件 > GlobalProtect IPSec 加密'
        }
        title={isEnglish ? 'GlobalProtect IPSec Crypto' : 'GlobalProtect IPSec 加密'}
        description={
          isEnglish
            ? 'GlobalProtect app IPSec crypto profiles with ordered encryption algorithms and SHA-1 authentication.'
            : 'GlobalProtect 应用的 IPSec 加密配置文件，包含有序加密算法与 SHA-1 认证。'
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
              {isEnglish ? 'Add Profile' : '添加配置文件'}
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
              ? 'Failed to load GlobalProtect IPSec Crypto profiles: '
              : 'GlobalProtect IPSec 加密配置文件读取失败：'}
            {error}
          </span>
          <button type="button" className="text-link gp-crypto-retry" onClick={reload}>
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
                ? 'Search profile, encryption or authentication...'
                : '搜索配置文件、加密算法或认证...'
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
            icon={query ? <Search size={24} /> : <LockKeyhole size={24} />}
            title={
              query
                ? isEnglish
                  ? 'No matching GlobalProtect IPSec Crypto profiles'
                  : '没有匹配的 GlobalProtect IPSec 加密配置文件'
                : isEnglish
                  ? 'No GlobalProtect IPSec Crypto profiles yet'
                  : '还没有 GlobalProtect IPSec 加密配置文件'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : isEnglish
                  ? 'Create a profile and choose one or more encryption algorithms.'
                  : '创建配置文件并选择一种或多种加密算法。'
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
                  {isEnglish ? 'Add Profile' : '添加配置文件'}
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table gp-crypto-table">
                <thead>
                  <tr>
                    <th>{isEnglish ? 'Name' : '名称'}</th>
                    <th>{isEnglish ? 'Encryption' : '加密算法'}</th>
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
                      <td className="gp-crypto-algos">
                        {row.encryption.length > 0
                          ? row.encryption.map((item, index) => (
                              <Badge key={`${item}-${index}`} tone="blue">
                                {item}
                              </Badge>
                            ))
                          : '—'}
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
                ? 'Add GlobalProtect IPSec Crypto Profile'
                : '添加 GlobalProtect IPSec 加密配置文件'
              : isEnglish
                ? 'Edit GlobalProtect IPSec Crypto Profile'
                : '编辑 GlobalProtect IPSec 加密配置文件'
            : ''
        }
        onClose={closeEditor}
        width={780}
        footer={
          <>
            <Button variant="secondary" onClick={closeEditor} disabled={saving}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="gp-crypto-form"
              loading={saving}
              disabled={!editor || saving || offline}
            >
              {isEnglish ? 'Save' : '保存'}
            </Button>
          </>
        }
      >
        {editor ? (
          <form id="gp-crypto-form" className="form-stack" onSubmit={submitEditor}>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
            <Field
              label={isEnglish ? 'Name' : '名称'}
              hint={
                isEnglish
                  ? 'Starts with a letter; up to 31 letters, digits, dots, underscores or hyphens.'
                  : '以字母开头，最多 31 个字母、数字、点、下划线或连字符。'
              }
              required
              htmlFor="gp-crypto-name"
            >
              <TextInput
                id="gp-crypto-name"
                value={editor.name}
                disabled={!editor.isNew || saving}
                maxLength={MAX_NAME}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => updateEditor({ name: event.target.value })}
              />
            </Field>

            <Field label={isEnglish ? 'Encryption' : '加密算法'}>
              <div className="gp-crypto-table-wrap">
                <div className="table-wrap gp-crypto-table-scroll">
                  <table className="data-table gp-crypto-edit-table">
                    <thead>
                      <tr>
                        <th className="gp-crypto-index">#</th>
                        <th>{isEnglish ? 'Encryption Algorithm' : '加密算法'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {editor.encryption.length === 0 ? (
                        <tr>
                          <td colSpan={2} className="gp-crypto-empty-cell">
                            {isEnglish
                              ? 'No encryption algorithms selected.'
                              : '尚未选择加密算法。'}
                          </td>
                        </tr>
                      ) : (
                        editor.encryption.map((algorithm, index) => (
                          <tr key={`${algorithm}-${index}`}>
                            <td className="gp-crypto-index">{index + 1}</td>
                            <td>
                              <div className="gp-crypto-row">
                                <SelectInput
                                  id={`gp-crypto-encryption-${index}`}
                                  value={algorithm}
                                  disabled={saving}
                                  aria-label={
                                    isEnglish
                                      ? `Encryption algorithm ${index + 1}`
                                      : `加密算法 ${index + 1}`
                                  }
                                  onChange={(event) =>
                                    updateEncryption(index, event.target.value)
                                  }
                                >
                                  {!ENCRYPTION_OPTIONS.includes(algorithm) ? (
                                    <option value={algorithm}>{algorithm}</option>
                                  ) : null}
                                  {ENCRYPTION_OPTIONS.map((option) => (
                                    <option key={option} value={option}>
                                      {option}
                                    </option>
                                  ))}
                                </SelectInput>
                                <IconButton
                                  label={isEnglish ? 'Move Up' : '上移'}
                                  onClick={() => moveEncryption(index, -1)}
                                  disabled={index === 0 || saving}
                                >
                                  <ArrowUp size={15} />
                                </IconButton>
                                <IconButton
                                  label={isEnglish ? 'Move Down' : '下移'}
                                  onClick={() => moveEncryption(index, 1)}
                                  disabled={index === editor.encryption.length - 1 || saving}
                                >
                                  <ArrowDown size={15} />
                                </IconButton>
                                <IconButton
                                  label={isEnglish ? 'Remove' : '移除'}
                                  tone="danger"
                                  onClick={() => removeEncryption(index)}
                                  disabled={saving}
                                >
                                  <CircleMinus size={15} />
                                </IconButton>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="gp-crypto-toolbar">
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<CirclePlus size={14} />}
                    onClick={addEncryption}
                    disabled={allEncryptionSelected || saving}
                  >
                    {isEnglish ? 'Add' : '添加'}
                  </Button>
                </div>
              </div>
            </Field>

            <Field
              label={isEnglish ? 'Authentication' : '认证'}
              htmlFor="gp-crypto-authentication"
            >
              <TextInput
                id="gp-crypto-authentication"
                value={editor.authentication.join(', ') || 'sha1'}
                readOnly
              />
            </Field>
            <p className="modal-description">
              {isEnglish
                ? 'To provide data integrity and authenticity protection, the aes-128-cbc cipher requires the SHA1 authentication algorithm. Because AES-GCM encryption algorithms (aes-128-gcm and aes-256-gcm) natively provide ESP integrity protection, the SHA1 authentication algorithm is ignored for these ciphers even though it is required during configuration.'
                : '为提供数据完整性与真实性保护，aes-128-cbc 加密算法需要 SHA1 认证算法。由于 AES-GCM 加密算法（aes-128-gcm 和 aes-256-gcm）自带 ESP 完整性保护，配置时虽然需要 SHA1 认证算法，但实际会忽略该算法。'}
            </p>
          </form>
        ) : null}
      </Modal>
    </div>
  )
}
