import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, RefreshCw } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  cloneElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import {
  applyOcspResponder,
  defaultOcspResponder,
  readOcspResponder,
  validateOcspResponder,
  type OcspResponderEditor
} from './OcspRespondersPage'
import {
  CwActionBar,
  CwDialog,
  CwFormRow,
  CwGrid,
  CwSearchBar
} from './classic/CwKit'
import './classic/cwui.css'

const BASE = '/config/shared/ocsp-responder'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'ocsp-responder' }]

interface Row {
  key: string
  name: string
  entry: XmlElement
  data: ReturnType<typeof readOcspResponder>
}

export function ClassicOcspRespondersPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [entries, setEntries] = useState<XmlElement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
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
        const result = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: BASE })).catch(emptyIfMissing)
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

  const rows = useMemo<Row[]>(() => {
    const needle = query.trim().toLowerCase()
    return [...entries]
      .sort((left, right) => (left.attributes.name ?? '').localeCompare(right.attributes.name ?? '', undefined, { numeric: true }))
      .map((entry) => {
        const name = entry.attributes.name ?? ''
        return { key: name, name, entry, data: readOcspResponder(entry) }
      })
      .filter(({ name, data }) => !needle || [name, data.hostName].join(' ').toLowerCase().includes(needle))
  }, [entries, query])

  const selectedEntries = useMemo(() => entries.filter((entry) => selectedKeys.includes(entry.attributes.name ?? '')), [entries, selectedKeys])

  const columns = useMemo(
    () => [
      { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 220, render: (row: Row) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openEdit(row.entry) }}>{row.name}</button> },
      { key: 'host', label: isEnglish ? 'HOST NAME' : '主机名', width: 420, render: (row: Row) => row.data.hostName }
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isEnglish]
  )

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
        ? { action: 'set', xpath: BASE, element: serializeElement(entry) }
        : { action: 'edit', xpath: `${BASE}/entry[@name='${editor.originalName.replace(/'/g, '&apos;')}']`, element: serializeElement(entry) }))
      notify(editor.isNew
        ? isEnglish ? `OCSP responder “${name}” created (not yet committed).` : `已创建 OCSP 响应者“${name}”（尚未提交）。`
        : isEnglish ? `OCSP responder “${name}” saved (not yet committed).` : `已保存 OCSP 响应者“${name}”（尚未提交）。`, 'success')
      setEditor(null)
      setSelectedKeys([])
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const deleteSelected = async (): Promise<void> => {
    if (offline || selectedEntries.length === 0) return
    const ok = await confirm({
      title: isEnglish ? 'Delete OCSP Responder' : '删除 OCSP 响应者',
      message: selectedEntries.length === 1
        ? isEnglish ? `Delete OCSP responder “${selectedEntries[0].attributes.name ?? ''}”?` : `确定删除 OCSP 响应者“${selectedEntries[0].attributes.name ?? ''}”吗？`
        : isEnglish ? `Delete ${selectedEntries.length} selected OCSP responders?` : `确定删除选中的 ${selectedEntries.length} 个 OCSP 响应者吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const entry of selectedEntries) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE}/entry[@name='${(entry.attributes.name ?? '').replace(/'/g, '&apos;')}']` }))
      }
      notify(isEnglish ? `${selectedEntries.length} OCSP responder(s) deleted (not yet committed).` : `已删除 ${selectedEntries.length} 个 OCSP 响应者（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || selectedEntries.length === 0 },
    { key: 'refresh', label: isEnglish ? 'Refresh' : '刷新', icon: <RefreshCw size={14} />, onClick: reload, disabled: loading }
  ]

  const dialog = editor ? (
    <CwDialog
      title={editor.isNew ? (isEnglish ? 'Add OCSP Responder' : '新建 OCSP 响应者') : (isEnglish ? `Edit OCSP Responder — ${editor.name}` : `编辑 OCSP 响应者 — ${editor.name}`)}
      isEnglish={isEnglish}
      onCancel={closeEditor}
      onConfirm={() => void save()}
      confirmDisabled={saving}
      confirmLabel={isEnglish ? 'Save OCSP Responder' : '保存 OCSP 响应者'}
      cancelLabel={isEnglish ? 'Cancel' : '取消'}
      width={620}
    >
      <CwFormRow label={isEnglish ? 'Name' : '名称'}>
        <input id="cw-ocsp-name" className="cwui-input" value={editor.name} disabled={!editor.isNew} maxLength={63} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
      </CwFormRow>
      <CwFormRow label={isEnglish ? 'Host Name' : '主机名'}>
        <input id="cw-ocsp-host" className="cwui-input" value={editor.hostName} maxLength={255} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ hostName: event.target.value })} />
      </CwFormRow>
      {formError ? <div className="cwui-form-error">{formError}</div> : null}
    </CwDialog>
  ) : null

  return (
    <div className="cwui-page cwui-ocsp-page">
      {error ? <div className="cwui-banner cwui-banner-error">{error}</div> : null}
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：OCSP 响应者编辑已禁用。'}</div> : null}
      <div className="cwui-toolbar">
        <CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} />
        <button type="button" className="cwui-btn" onClick={reload} disabled={loading}>{isEnglish ? 'Refresh' : '刷新'}</button>
      </div>
      <CwGrid
        groups={[{ columns }]}
        rows={rows}
        rowKey={(row) => row.key}
        selectedKeys={selectedKeys}
        onSelectKeys={setSelectedKeys}
        loading={loading}
        isEnglish={isEnglish}
      />
      <CwActionBar actions={actions} />
      {dialog}
    </div>
  )
}
