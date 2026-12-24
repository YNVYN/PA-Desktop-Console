import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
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
import {
  Button,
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
import './OcspRespondersPage.css'

const BASE_XPATH = '/config/shared/ocsp-responder'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'ocsp-responder' }]

export interface OcspResponderEditor {
  isNew: boolean
  originalName: string
  name: string
  hostName: string
  entry: XmlElement | null
}

function readText(parent: XmlElement | null | undefined, tag: string): string {
  return parent?.children.find((child) => child.tag === tag)?.text?.trim() ?? ''
}

export function readOcspResponder(entry: XmlElement): Omit<OcspResponderEditor, 'isNew' | 'originalName' | 'entry'> {
  return { name: entry.attributes.name ?? '', hostName: readText(entry, 'host-name') }
}

export function defaultOcspResponder(): Omit<OcspResponderEditor, 'isNew' | 'originalName' | 'name' | 'entry'> {
  return { hostName: '' }
}

export function applyOcspResponder(editor: OcspResponderEditor): XmlElement {
  const entry = editor.isNew
    ? emptyElement('entry', { name: editor.name.trim() })
    : cloneElement(editor.entry ?? emptyElement('entry', { name: editor.originalName }))
  entry.attributes.name = editor.name.trim()
  entry.children = entry.children.filter((child) => child.tag !== 'host-name')
  const host = emptyElement('host-name')
  host.text = editor.hostName.trim()
  entry.children.push(host)
  return entry
}

export function validateOcspResponder(editor: OcspResponderEditor, isEnglish: boolean, entries: XmlElement[]): string | null {
  const name = editor.name.trim()
  if (!name) return isEnglish ? 'Enter an OCSP responder name.' : '请输入 OCSP 响应者名称。'
  if (!/^[A-Za-z0-9._-]+$/.test(name) || name.length > 63) {
    return isEnglish ? 'OCSP responder name must be 1-63 letters, numbers, dots, underscores or hyphens.' : 'OCSP 响应者名称需为 1–63 个字符，仅支持字母、数字、点、下划线和短横线。'
  }
  if (editor.isNew && entries.some((entry) => (entry.attributes.name ?? '').toLowerCase() === name.toLowerCase())) {
    return isEnglish ? 'An OCSP responder with this name already exists.' : '已存在同名 OCSP 响应者。'
  }
  const host = editor.hostName.trim()
  if (!host) return isEnglish ? 'Enter the OCSP responder host name.' : '请输入 OCSP 响应者主机名。'
  if (!/^[:a-zA-Z0-9._-]+$/.test(host) || host.length > 255) {
    return isEnglish ? 'OCSP responder host name must contain letters, numbers, dots, underscores, hyphens or colons, up to 255 characters.' : 'OCSP 响应者主机名需由字母、数字、点、下划线、短横线或冒号组成，最多 255 个字符。'
  }
  return null
}

export function OcspRespondersPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<OcspResponderEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const reload = useCallback((): void => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      try {
        const emptyIfMissing = (failure: unknown) => {
          if (isMissingNodeError(failure)) return { raw: '' } as { raw: string }
          throw failure
        }
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE_XPATH })).catch(emptyIfMissing)
        if (cancelled) return
        setEntries((parseConfigResponse(result.raw, STEPS)?.children ?? []).filter((child): child is XmlElement => child.tag === 'entry' && Boolean(child.attributes.name)))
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
    return [...entries]
      .sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
      .map((entry) => ({ entry, name: entry.attributes.name ?? '', data: readOcspResponder(entry) }))
      .filter(({ name, data }) => !needle || [name, data.hostName].join(' ').toLowerCase().includes(needle))
  }, [entries, query])

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', ...defaultOcspResponder(), entry: null })
    setFormError('')
  }

  const openEdit = (entry: XmlElement): void => {
    const name = entry.attributes.name ?? ''
    setEditor({ isNew: false, originalName: name, ...readOcspResponder(entry), entry: cloneElement(entry) })
    setFormError('')
  }

  const closeEditor = (): void => {
    if (saving) return
    setEditor(null)
    setFormError('')
  }

  const updateEditor = (patch: Partial<OcspResponderEditor>): void => {
    setEditor((current) => (current ? { ...current, ...patch } : current))
    setFormError('')
  }

  const save = async (): Promise<void> => {
    if (!editor || saving || offline) return
    const name = editor.name.trim()
    const validationError = validateOcspResponder({ ...editor, name }, isEnglish, entries)
    if (validationError) {
      setFormError(validationError)
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const entry = applyOcspResponder({ ...editor, name })
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: BASE_XPATH, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${BASE_XPATH}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `OCSP responder “${name}” created (not yet committed).` : `已创建 OCSP 响应者“${name}”（尚未提交）。`
        : isEnglish ? `OCSP responder “${name}” saved (not yet committed).` : `已保存 OCSP 响应者“${name}”（尚未提交）。`, 'success')
      setEditor(null)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const removeEntry = async (entry: XmlElement): Promise<void> => {
    if (offline) return
    const name = entry.attributes.name ?? ''
    const ok = await confirm({
      title: isEnglish ? 'Delete OCSP Responder' : '删除 OCSP 响应者',
      message: isEnglish ? `Delete OCSP responder “${name}”?` : `确定删除 OCSP 响应者“${name}”吗？`,
      confirmLabel: isEnglish ? 'Delete Responder' : '删除响应者',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE_XPATH}/entry[@name='${name.replace(/'/g, '&apos;')}']` }))
      notify(isEnglish ? `OCSP responder “${name}” deleted (not yet committed).` : `已删除 OCSP 响应者“${name}”（尚未提交）。`, 'success')
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  return (
    <div className="page ocsp-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device > Certificate Management' : '设备 > 证书管理'}
        title={isEnglish ? 'OCSP Responders' : 'OCSP 响应者'}
        description={isEnglish ? 'Configure OCSP responder names and host names for certificate status checks.' : '配置用于证书状态检查的 OCSP 响应者名称与主机名。'}
        actions={<Button variant="secondary" icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />} onClick={reload} disabled={loading}>{isEnglish ? 'Refresh' : '刷新'}</Button>}
      />
      <section className="panel">
        <div className="toolbar">
          <SearchInput value={query} onChange={setQuery} placeholder={isEnglish ? 'Search OCSP responders...' : '搜索 OCSP 响应者...'} />
          <div className="toolbar-meta"><span>{isEnglish ? `${rows.length} responder(s)` : `共 ${rows.length} 条`}</span><Button variant="primary" icon={<Plus size={16} />} onClick={openCreate} disabled={offline || loading}>{isEnglish ? 'Add OCSP Responder' : '新建 OCSP 响应者'}</Button></div>
        </div>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        {loading ? <SkeletonRows rows={4} /> : rows.length === 0 ? (
          <EmptyState icon={<Plus size={26} />} title={isEnglish ? 'No OCSP responders' : '尚无 OCSP 响应者'} description={isEnglish ? 'Add an OCSP responder to use with certificate profiles.' : '添加 OCSP 响应者以供证书配置使用。'} />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>{isEnglish ? 'Name' : '名称'}</th><th>{isEnglish ? 'Host Name' : '主机名'}</th><th>{isEnglish ? 'Actions' : '操作'}</th></tr></thead>
              <tbody>
                {rows.map(({ entry, name, data }) => (
                  <tr key={name}>
                    <td><strong>{name}</strong></td>
                    <td>{data.hostName}</td>
                    <td className="col-actions"><div className="row-actions">
                      <IconButton label={isEnglish ? `Edit ${name}` : `编辑 ${name}`} onClick={() => openEdit(entry)} disabled={loading}><Pencil size={15} /></IconButton>
                      <IconButton label={isEnglish ? `Delete ${name}` : `删除 ${name}`} tone="danger" onClick={() => void removeEntry(entry)} disabled={offline || loading}><Trash2 size={15} /></IconButton>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <Drawer
        open={editor !== null}
        title={editor ? (editor.isNew ? (isEnglish ? 'Add OCSP Responder' : '新建 OCSP 响应者') : (isEnglish ? `Edit “${editor.name}”` : `编辑 OCSP 响应者“${editor.name}”`)) : ''}
        description={isEnglish ? 'Changes are written to the candidate configuration and take effect after commit.' : '保存后写入候选配置，提交后生效。'}
        width={620}
        onClose={closeEditor}
        footer={editor ? (
          <div className="ocsp-footer">
            <Button variant="secondary" onClick={closeEditor} disabled={saving}>{isEnglish ? 'Cancel' : '取消'}</Button>
            <Button variant="primary" icon={<Plus size={15} />} loading={saving} disabled={saving || offline} onClick={() => void save()}>{isEnglish ? 'Save OCSP Responder' : '保存 OCSP 响应者'}</Button>
          </div>
        ) : undefined}
      >
        {editor ? (
          <div className="ocsp-editor">
            <Field label={isEnglish ? 'Name' : '名称'} required hint={isEnglish ? 'Letters, numbers, ".", "_" and "-" are allowed; maximum 63 characters.' : '支持字母、数字、点、下划线和短横线，最多 63 个字符。'}>
              <TextInput value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" aria-label={isEnglish ? 'OCSP responder name' : 'OCSP 响应者名称'} onChange={(event) => updateEditor({ name: event.target.value })} />
            </Field>
            <Field label={isEnglish ? 'Host Name' : '主机名'} required hint={isEnglish ? 'OCSP responder host name or IP address.' : 'OCSP 响应者主机名或 IP 地址。'}>
              <TextInput value={editor.hostName} maxLength={255} spellCheck={false} autoComplete="off" aria-label={isEnglish ? 'OCSP responder host name' : 'OCSP 响应者主机名'} onChange={(event) => updateEditor({ hostName: event.target.value })} />
            </Field>
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
