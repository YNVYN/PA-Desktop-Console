import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleMinus, CirclePlus, Copy, FileDown } from 'lucide-react'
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
import { CwActionBar, CwDialog, CwFormRow, CwGrid, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicNetworkGeneric.css'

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

export function ClassicClientlessAppsPage(): JSX.Element {
  const { offline, language, session, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const vsysName = (session.vsys ?? '').trim() || 'vsys1'
  const baseXPath = `/config/devices/entry[@name='${DEVICE_NAME}']/vsys/entry[@name='${vsysName}']/global-protect/clientless-app`
  const steps = useMemo<PathStep[]>(() => [
    { key: 'devices' },
    { key: 'entry', name: DEVICE_NAME },
    { key: 'vsys' },
    { key: 'entry', name: vsysName },
    { key: 'global-protect' },
    { key: 'clientless-app' }
  ], [vsysName])

  const [rows, setRows] = useState<ClientlessRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [editor, setEditor] = useState<ClientlessEditor | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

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
        setRows((node?.children ?? [])
          .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
          .map(readRow)
          .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true })))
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
    return rows.filter((row) => !needle || [row.name, row.homeUrl, row.description].join(' ').toLowerCase().includes(needle))
  }, [query, rows])

  const selectedRows = useMemo(() => rows.filter((row) => selectedKeys.includes(row.name)), [rows, selectedKeys])
  const hasSelection = selectedRows.length > 0

  const openCreate = (): void => {
    setEditor({ isNew: true, originalName: '', name: '', homeUrl: '', description: '', icon: '', entry: null })
    setFormError('')
  }

  const openEdit = (row: ClientlessRow): void => {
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
    setEditor((current) => current ? { ...current, ...patch } : current)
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
      setFormError(isEnglish ? 'The application name can be up to 31 characters.' : '应用名称最多 31 个字符。')
      return
    }
    if (editor.isNew && rows.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
      setFormError(isEnglish ? 'An application with this name already exists.' : '已存在同名应用。')
      return
    }
    if (!homeUrl) {
      setFormError(isEnglish ? 'Enter the application home URL.' : '请输入应用主页 URL。')
      return
    }
    if (homeUrl.length > 255) {
      setFormError(isEnglish ? 'The application home URL can be up to 255 characters.' : '应用主页 URL 最多 255 个字符。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const updated = applyEditor(editor)
      await unwrap(window.pa.executeRawApi(editor.isNew
        ? { action: 'set', xpath: baseXPath, element: serializeElement(updated) }
        : { action: 'edit', xpath: `${baseXPath}/entry[@name='${escapePredicate(editor.originalName)}']`, element: serializeElement(updated) }))
      notify(editor.isNew
        ? isEnglish ? `Clientless application “${name}” created (not yet committed).` : `已创建无客户端应用“${name}”（尚未提交）。`
        : isEnglish ? `Clientless application “${name}” saved (not yet committed).` : `已保存无客户端应用“${name}”（尚未提交）。`, 'success')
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
    if (offline || !hasSelection) return
    const ok = await confirm({
      title: isEnglish ? 'Delete Clientless Application' : '删除无客户端应用',
      message: selectedRows.length === 1
        ? isEnglish ? `Delete clientless application “${selectedRows[0].name}”?` : `确定删除无客户端应用“${selectedRows[0].name}”吗？`
        : isEnglish ? `Delete ${selectedRows.length} selected clientless applications?` : `确定删除选中的 ${selectedRows.length} 个无客户端应用吗？`,
      confirmLabel: isEnglish ? 'Delete' : '删除',
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      danger: true
    })
    if (!ok) return
    try {
      for (const row of selectedRows) {
        await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${baseXPath}/entry[@name='${escapePredicate(row.name)}']` }))
      }
      notify(isEnglish ? `${selectedRows.length} clientless application(s) deleted (not yet committed).` : `已删除 ${selectedRows.length} 个无客户端应用（尚未提交）。`, 'success')
      setSelectedKeys([])
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const cloneSelected = async (): Promise<void> => {
    if (offline || selectedRows.length !== 1) return
    const source = selectedRows[0]
    const name = uniqueCopyName(source.name, rows.map((row) => row.name), MAX_NAME)
    try {
      const copied = cloneElement(source.entry)
      copied.attributes.name = name
      await unwrap(window.pa.executeRawApi({ action: 'set', xpath: baseXPath, element: serializeElement(copied) }))
      notify(isEnglish ? `Cloned “${source.name}” as “${name}” (not yet committed).` : `已将“${source.name}”克隆为“${name}”（尚未提交）。`, 'success')
      setSelectedKeys([name])
      reload()
    } catch (cloneError) {
      notify(`${isEnglish ? 'Clone failed: ' : '克隆失败：'}${messageOf(cloneError)}`, 'error')
    }
  }

  const exportCsv = (): void => {
    const header = ['Name', 'Location', 'Application URL', 'Description']
    const lines = rows.map((row) => [row.name, vsysName, row.homeUrl, row.description].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const blob = new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'clientless-apps.csv'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    {
      key: 'name',
      label: isEnglish ? 'NAME' : '名称',
      width: 240,
      render: (row: ClientlessRow) => <button type="button" className="cwui-link" title={row.name} onClick={(event) => { event.stopPropagation(); openEdit(row) }}>{row.name}</button>
    },
    {
      key: 'location',
      label: isEnglish ? 'LOCATION' : '位置',
      width: 180,
      render: () => vsysName
    },
    {
      key: 'url',
      label: isEnglish ? 'APPLICATION URL' : '应用 URL',
      width: 520,
      render: (row: ClientlessRow) => row.homeUrl
    }
  ]

  const actions = [
    { key: 'add', label: isEnglish ? 'Add' : '添加', icon: <CirclePlus size={14} />, onClick: openCreate, disabled: offline },
    { key: 'delete', label: isEnglish ? 'Delete' : '删除', icon: <CircleMinus size={14} />, onClick: () => void deleteSelected(), disabled: offline || !hasSelection },
    { key: 'clone', label: isEnglish ? 'Clone' : '克隆', icon: <Copy size={14} />, onClick: () => void cloneSelected(), disabled: offline || selectedRows.length !== 1 },
    { key: 'export', label: 'PDF/CSV', icon: <FileDown size={14} />, onClick: exportCsv }
  ]

  return (
    <div className="cwui-page cwui-clientless-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：无客户端应用编辑已禁用。'}</div> : null}
      {error ? (
        <div className="cwui-banner cwui-banner-error">
          {isEnglish ? 'Failed to load clientless applications: ' : '无客户端应用读取失败：'}{error}
          <button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button>
        </div>
      ) : null}
      <div className="cwui-topline">
        <CwSearchBar value={query} onChange={setQuery} count={filteredRows.length} isEnglish={isEnglish} />
      </div>
      <CwGrid
        groups={[{ columns }]}
        rows={filteredRows}
        rowKey={(row) => row.name}
        selectedKeys={selectedKeys}
        onSelectKeys={setSelectedKeys}
        loading={loading}
        isEnglish={isEnglish}
      />
      <CwActionBar actions={actions} />
      {editor ? (
        <CwDialog
          title={isEnglish ? 'Clientless Application' : '无客户端应用'}
          isEnglish={isEnglish}
          onCancel={closeEditor}
          onConfirm={() => void save()}
          confirmDisabled={saving || offline}
          width={500}
        >
          <div className="cwui-form cwui-clientless-dialog">
            <CwFormRow label={isEnglish ? 'Name' : '名称'}>
              <input id="cw-clientless-name" className={`cwui-input ${!editor.name.trim() ? 'is-invalid' : ''}`} value={editor.name} disabled={!editor.isNew} maxLength={MAX_NAME} spellCheck={false} autoComplete="off" onChange={(event) => updateEditor({ name: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Application Home URL' : '应用主页 URL'}>
              <input id="cw-clientless-url" className={`cwui-input ${!editor.homeUrl.trim() ? 'is-invalid' : ''}`} value={editor.homeUrl} maxLength={255} spellCheck={false} autoComplete="off" placeholder="https://" onChange={(event) => updateEditor({ homeUrl: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Application Description' : '应用描述'}>
              <input id="cw-clientless-description" className="cwui-input" value={editor.description} maxLength={1023} spellCheck={false} onChange={(event) => updateEditor({ description: event.target.value })} />
            </CwFormRow>
            <CwFormRow label={isEnglish ? 'Application Icon' : '应用图标'}>
              <div className="cwui-clientless-icon-row">
                <input id="cw-clientless-icon" className="cwui-input" value={editor.icon} maxLength={180000} spellCheck={false} placeholder={isEnglish ? 'None' : '无'} onChange={(event) => updateEditor({ icon: event.target.value })} />
                {editor.icon ? (
                  <button type="button" className="cwui-icon-btn" title={isEnglish ? 'Clear icon' : '清除图标'} onClick={() => updateEditor({ icon: '' })}><CircleMinus size={13} /></button>
                ) : null}
              </div>
            </CwFormRow>
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
    </div>
  )
}
