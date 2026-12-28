import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download, Trash2, Upload } from 'lucide-react'
import type { PathStep, XmlElement } from '../lib/configSchema'
import {
  emptyElement,
  isMissingNodeError,
  parseConfigResponse,
  serializeElement
} from '../lib/configSchema'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import { downloadTextFile } from '../lib/format'
import { CwDialog, CwGrid, CwSearchBar } from './classic/CwKit'
import './classic/cwui.css'
import './ClassicDeviceGeneric.css'

const BASE = '/config/shared/response-page'
const STEPS: PathStep[] = [{ key: 'shared' }, { key: 'response-page' }]

interface ResponsePageDef {
  element: string
  label: string
  title?: string
  action?: string
  array?: boolean
}
interface ResponsePageRow {
  key: string
  def: ResponsePageDef
  type: string
  action: string
  location: 'Default'
  name: string
  content: string
}

const RESPONSE_PAGE_DEFS: ResponsePageDef[] = [
  { element: 'virus-block-page', label: 'Antivirus / Anti-spyware Block Page', title: 'Antivirus / Anti Spyware Block Page' },
  { element: 'application-block-page', label: 'Application Block Page', action: 'Disabled' },
  { element: 'captive-portal-text', label: 'Captive Portal Comfort Page' },
  { element: 'data-filter-block-page', label: 'Data Filtering Block Page' },
  { element: 'file-block-continue-page', label: 'File Blocking Continue Page' },
  { element: 'file-block-page', label: 'File Blocking Block Page' },
  { element: 'global-protect-portal-custom-help-page', label: 'GlobalProtect App Help Page', array: true },
  { element: 'global-protect-portal-custom-login-page', label: 'GlobalProtect Portal Login Page', array: true },
  { element: 'global-protect-portal-custom-home-page', label: 'GlobalProtect Portal Home Page', array: true },
  { element: 'global-protect-portal-custom-welcome-page', label: 'GlobalProtect App Welcome Page', array: true },
  { element: 'mfa-login-page', label: 'MFA Login Page' },
  { element: 'saml-auth-internal-error-page', label: 'SAML Auth Internal Error Page' },
  { element: 'ssl-cert-status-page', label: 'SSL Certificate Errors Notify Page' },
  { element: 'ssl-optout-text', label: 'SSL Decryption Opt-out Page', action: 'Disabled' },
  { element: 'url-block-page', label: 'URL Filtering and Category Match Block Page' },
  { element: 'url-coach-text', label: 'URL Filtering Continue and Override Page' },
  { element: 'safe-search-block-page', label: 'URL Filtering Safe Search Block Page' },
  { element: 'credential-block-page', label: 'Anti Phishing Block Page' },
  { element: 'credential-coach-text', label: 'Anti Phishing Continue Page' }
]

function childOf(parent: XmlElement | null | undefined, tag: string): XmlElement | null {
  return parent?.children.find((child) => child.tag === tag) ?? null
}
function pageText(def: ResponsePageDef, base: XmlElement | null): string {
  const node = childOf(base, def.element)
  if (!node) return ''
  if (def.array) {
    const entry = node.children.find((child) => child.tag === 'entry')
    return entry ? childOf(entry, 'page')?.text ?? '' : ''
  }
  return node.text ?? ''
}

export function ClassicBlockPagesPage(): JSX.Element {
  const { offline, language, notify, confirm } = useApp()
  const isEnglish = language === 'en'
  const [base, setBase] = useState<XmlElement | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState('')
  const [openDef, setOpenDef] = useState<ResponsePageDef | null>(null)
  const [contentOpen, setContentOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const fileInputRef = useRef<HTMLInputElement | null>(null)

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
        setBase(parseConfigResponse(result.raw, STEPS))
      } catch (loadError) {
        if (cancelled) return
        if (isMissingNodeError(loadError)) setBase(null)
        else {
          setError(messageOf(loadError))
          setBase(null)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [reloadKey])

  const rows = useMemo<ResponsePageRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return RESPONSE_PAGE_DEFS.map((def) => {
      const contents = pageText(def, base)
      return {
        key: def.element,
        def,
        type: def.label,
        action: def.action ? (isEnglish ? def.action : '已禁用') : '',
        location: 'Default' as const,
        name: '',
        content: contents
      }
    }).filter((row) => !needle || [row.type, row.action, row.location, row.name].join(' ').toLowerCase().includes(needle))
  }, [base, query, isEnglish])

  const columns = useMemo(() => [
    { key: 'type', label: isEnglish ? 'TYPE' : '类型', width: 520, render: (row: ResponsePageRow) => <button type="button" className="cwui-link" onClick={(event) => { event.stopPropagation(); openTypeDialog(row) }}>{row.type}</button> },
    { key: 'action', label: isEnglish ? 'ACTION' : '操作', width: 170, render: (row: ResponsePageRow) => row.action },
    { key: 'location', label: isEnglish ? 'LOCATION' : '位置', width: 180, render: (row: ResponsePageRow) => row.location },
    { key: 'name', label: isEnglish ? 'NAME' : '名称', width: 260, render: (row: ResponsePageRow) => row.name }
  ], [isEnglish])

  const openTypeDialog = (row: ResponsePageRow): void => {
    setOpenDef(row.def)
    setContentOpen(false)
    setFormError('')
    setDraft(row.content)
  }
  const closeTypeDialog = (): void => {
    if (saving) return
    setOpenDef(null)
    setContentOpen(false)
    setFormError('')
  }
  const openContentDialog = (): void => {
    if (!openDef) return
    setDraft(pageText(openDef, base))
    setContentOpen(true)
    setFormError('')
  }
  const saveContent = async (): Promise<void> => {
    if (!openDef || saving || offline) return
    if (openDef.array) {
      setFormError(isEnglish ? 'GlobalProtect custom pages are array entries and cannot be edited from this classic page yet.' : 'GlobalProtect 自定义页面使用数组条目，当前经典页面尚不支持在此编辑。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const node = emptyElement(openDef.element)
      node.text = draft
      await unwrap(window.pa.executeRawApi({ action: 'set', xpath: BASE, element: serializeElement(node) }))
      notify(isEnglish ? `Response page “${openDef.label}” saved (not yet committed).` : `已保存响应页“${openDef.label}”（尚未提交）。`, 'success')
      setContentOpen(false)
      setOpenDef(null)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally { setSaving(false) }
  }
  const deleteContent = async (): Promise<void> => {
    if (!openDef || saving || offline) return
    if (openDef.array) {
      notify(isEnglish ? 'GlobalProtect custom page arrays can only be removed from the original Web UI.' : 'GlobalProtect 自定义页面数组请在原版 Web UI 中删除。', 'info')
      return
    }
    const ok = await confirm({
      title: isEnglish ? 'Delete Response Page' : '删除响应页',
      message: isEnglish ? `Delete the content for “${openDef.label}” and restore the default?` : `确定删除“${openDef.label}”的内容并恢复默认吗？`,
      details: isEnglish ? ['Deletion is written to the candidate configuration and takes effect after commit.'] : ['删除会写入候选配置，提交后生效。'],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(window.pa.executeRawApi({ action: 'delete', xpath: `${BASE}/${openDef.element}` }))
      notify(isEnglish ? `Response page “${openDef.label}” deleted (not yet committed).` : `已删除响应页“${openDef.label}”（尚未提交）。`, 'success')
      setOpenDef(null)
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }
  const importContent = (file: File): void => {
    void file.text().then((text) => {
      setDraft(text)
      setContentOpen(true)
      setFormError('')
    }).catch((readError) => notify(`${isEnglish ? 'Import failed: ' : '导入失败：'}${messageOf(readError)}`, 'error'))
  }

  return (
    <div className="cwui-page cwui-response-page">
      {offline ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'Offline: editing is disabled.' : '当前离线：响应页编辑已禁用。'}</div> : null}
      {error ? <div className="cwui-banner cwui-banner-error">{isEnglish ? 'Failed to load response pages: ' : '响应页读取失败：'}{error}<button type="button" className="cwui-link" onClick={reload}>{isEnglish ? 'Retry' : '重试'}</button></div> : null}
      <div className="cwui-topline"><CwSearchBar value={query} onChange={setQuery} count={rows.length} isEnglish={isEnglish} /></div>
      <CwGrid
        groups={[{ columns }]}
        rows={rows}
        rowKey={(row) => row.key}
        selectedKeys={[]}
        onSelectKeys={() => undefined}
        loading={loading}
        isEnglish={isEnglish}
        showCheckboxes={false}
      />
      {openDef && !contentOpen ? (
        <CwDialog
          title={openDef.title ?? openDef.label}
          isEnglish={isEnglish}
          onCancel={closeTypeDialog}
          onConfirm={closeTypeDialog}
          width={500}
          footer={(
            <>
              <button type="button" className="cwui-btn" onClick={() => void deleteContent()} disabled={offline || openDef.array} title={openDef.array ? (isEnglish ? 'GlobalProtect custom page arrays are not editable here.' : 'GlobalProtect 自定义页面数组不能在此编辑。') : undefined}><Trash2 size={13} />{isEnglish ? 'Delete' : '删除'}</button>
              <button type="button" className="cwui-btn" onClick={() => fileInputRef.current?.click()} disabled={offline || openDef.array}><Upload size={13} />{isEnglish ? 'Import' : '导入'}</button>
              <button type="button" className="cwui-btn" onClick={() => downloadTextFile(`${openDef.element}.html`, pageText(openDef, base), 'text/html;charset=utf-8')}><Download size={13} />{isEnglish ? 'Export' : '导出'}</button>
              <button type="button" className="cwui-btn cwui-btn-primary" onClick={closeTypeDialog}>{isEnglish ? 'Close' : '关闭'}</button>
            </>
          )}
        >
          <div className="cwui-response-type-dialog">
            <table className="cwui-response-locations">
              <thead><tr><th><input type="checkbox" readOnly aria-label={isEnglish ? 'Select' : '选择'} /></th><th>{isEnglish ? 'LOCATION' : '位置'}</th></tr></thead>
              <tbody>
                <tr onClick={openContentDialog} title={isEnglish ? 'Open page content' : '打开页面内容'}>
                  <td><input type="checkbox" readOnly checked={false} aria-label={isEnglish ? 'Select Predefined' : '选择预定义'} /></td>
                  <td>{isEnglish ? 'Predefined' : '预定义'}</td>
                </tr>
              </tbody>
            </table>
            <div className="cwui-response-dialog-help">{isEnglish ? 'Click the location row to view or edit the page content.' : '点击位置行可查看或编辑页面内容。'}</div>
          </div>
        </CwDialog>
      ) : null}
      {openDef && contentOpen ? (
        <CwDialog
          title={`${openDef.title ?? openDef.label}${isEnglish ? ' - Content' : ' - 内容'}`}
          isEnglish={isEnglish}
          onCancel={() => { setContentOpen(false); setFormError('') }}
          onConfirm={() => void saveContent()}
          confirmDisabled={saving || offline || openDef.array}
          confirmLabel={isEnglish ? 'Save' : '保存'}
          width={720}
        >
          <div className="cwui-form">
            {openDef.array ? <div className="cwui-banner cwui-banner-warn">{isEnglish ? 'GlobalProtect custom pages are array entries and cannot be edited from this classic page yet.' : 'GlobalProtect 自定义页面使用数组条目，当前经典页面尚不支持在此编辑。'}</div> : null}
            <textarea id="cw-response-page-content" className="cwui-input cwui-textarea cwui-response-content" value={draft} readOnly={openDef.array} spellCheck={false} onChange={(event) => setDraft(event.target.value)} />
            {formError ? <div className="cwui-form-error">{formError}</div> : null}
          </div>
        </CwDialog>
      ) : null}
      <input
        ref={fileInputRef}
        type="file"
        accept=".html,.htm,.txt"
        style={{ display: 'none' }}
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) importContent(file)
        }}
      />
    </div>
  )
}
