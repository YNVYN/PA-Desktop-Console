import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download, FileText, RefreshCw, Search, Trash2, Upload } from 'lucide-react'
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
import { downloadTextFile } from '../lib/format'
import {
  Button,
  Checkbox,
  EmptyState,
  Modal,
  Notice,
  PageHeader,
  SearchInput,
  SkeletonRows,
  Textarea
} from '../components/ui'
import './BlockPagesPage.css'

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
  location: string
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

export function BlockPagesPage(): JSX.Element {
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
        const emptyIfMissing = (failure: unknown): { raw: string } => {
          if (isMissingNodeError(failure)) return { raw: '' }
          throw failure
        }
        const result = await unwrap(
          window.pa.executeRawApi({ action: 'get', xpath: BASE })
        ).catch(emptyIfMissing)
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
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const rows = useMemo<ResponsePageRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return RESPONSE_PAGE_DEFS.map((def) => ({
      key: def.element,
      def,
      type: def.label,
      action: def.action ? (isEnglish ? def.action : '已禁用') : '',
      location: 'Default',
      name: '',
      content: pageText(def, base)
    })).filter(
      (row) =>
        !needle ||
        [row.type, row.action, row.location, row.name].join(' ').toLowerCase().includes(needle)
    )
  }, [base, query, isEnglish])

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
      setFormError(
        isEnglish
          ? 'GlobalProtect custom pages are array entries and cannot be edited from this page yet.'
          : 'GlobalProtect 自定义页面使用数组条目，当前页面尚不支持在此编辑。'
      )
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const existing = childOf(base, openDef.element)
      const node = existing ? cloneElement(existing) : emptyElement(openDef.element)
      node.text = draft
      await unwrap(
        window.pa.executeRawApi({ action: 'set', xpath: BASE, element: serializeElement(node) })
      )
      notify(
        isEnglish
          ? `Response page “${openDef.label}” saved (not yet committed).`
          : `已保存响应页“${openDef.label}”（尚未提交）。`,
        'success'
      )
      setContentOpen(false)
      setOpenDef(null)
      reload()
    } catch (saveError) {
      setFormError(`${isEnglish ? 'Save failed: ' : '保存失败：'}${messageOf(saveError)}`)
    } finally {
      setSaving(false)
    }
  }

  const deleteContent = async (): Promise<void> => {
    if (!openDef || saving || offline) return
    if (openDef.array) {
      notify(
        isEnglish
          ? 'GlobalProtect custom page arrays can only be removed from the original Web UI.'
          : 'GlobalProtect 自定义页面数组请在原版 Web UI 中删除。',
        'info'
      )
      return
    }
    const ok = await confirm({
      title: isEnglish ? 'Delete Response Page' : '删除响应页',
      message: isEnglish
        ? `Delete the content for “${openDef.label}” and restore the default?`
        : `确定删除“${openDef.label}”的内容并恢复默认吗？`,
      details: isEnglish
        ? ['Deletion is written to the candidate configuration and takes effect after commit.']
        : ['删除会写入候选配置，提交后生效。'],
      confirmLabel: isEnglish ? 'Delete' : '删除',
      danger: true
    })
    if (!ok) return
    try {
      await unwrap(
        window.pa.executeRawApi({ action: 'delete', xpath: `${BASE}/${openDef.element}` })
      )
      notify(
        isEnglish
          ? `Response page “${openDef.label}” deleted (not yet committed).`
          : `已删除响应页“${openDef.label}”（尚未提交）。`,
        'success'
      )
      setOpenDef(null)
      reload()
    } catch (deleteError) {
      notify(`${isEnglish ? 'Delete failed: ' : '删除失败：'}${messageOf(deleteError)}`, 'error')
    }
  }

  const importContent = (file: File): void => {
    void file
      .text()
      .then((text) => {
        setDraft(text)
        setContentOpen(true)
        setFormError('')
      })
      .catch((readError) =>
        notify(`${isEnglish ? 'Import failed: ' : '导入失败：'}${messageOf(readError)}`, 'error')
      )
  }

  const loadingState = loading && base === null && !error

  return (
    <div className="page block-pages-page">
      <PageHeader
        eyebrow={isEnglish ? 'Device' : '设备'}
        title={isEnglish ? 'Response Pages' : '响应页面'}
        description={
          isEnglish
            ? 'Customize the block, continue, notification and portal pages displayed to users.'
            : '自定义向用户显示的阻止、继续、通知与门户页面。'
        }
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} className={loading ? 'spin' : ''} />}
            onClick={reload}
            disabled={loading}
          >
            {isEnglish ? 'Refresh' : '刷新'}
          </Button>
        }
      />

      {offline ? (
        <Notice tone="warning">
          {isEnglish ? 'Offline: editing is disabled.' : '当前离线：响应页编辑已禁用。'}
        </Notice>
      ) : null}
      {error ? (
        <Notice tone="danger">
          <span>
            {isEnglish ? 'Failed to load response pages: ' : '响应页读取失败：'}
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
            placeholder={isEnglish ? 'Search response pages...' : '搜索响应页面...'}
          />
          <div className="toolbar-meta">
            <span>{isEnglish ? `${rows.length} page(s)` : `共 ${rows.length} 条`}</span>
          </div>
        </div>

        {loadingState ? (
          <SkeletonRows rows={6} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={query ? <Search size={26} /> : <FileText size={26} />}
            title={
              query
                ? isEnglish
                  ? 'No matching response pages'
                  : '没有匹配的响应页面'
                : isEnglish
                  ? 'No response pages'
                  : '尚无响应页面'
            }
            description={
              query
                ? isEnglish
                  ? 'Try a different search.'
                  : '请尝试调整搜索关键词。'
                : undefined
            }
            action={
              query ? (
                <Button onClick={() => setQuery('')}>{isEnglish ? 'Clear search' : '清除搜索'}</Button>
              ) : undefined
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: '48%' }}>{isEnglish ? 'Type' : '类型'}</th>
                  <th style={{ width: '14%' }}>{isEnglish ? 'Action' : '操作'}</th>
                  <th style={{ width: '14%' }}>{isEnglish ? 'Location' : '位置'}</th>
                  <th>{isEnglish ? 'Name' : '名称'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key}>
                    <td>
                      <button
                        type="button"
                        className="link-cell"
                        onClick={() => openTypeDialog(row)}
                        disabled={loading}
                      >
                        {row.type}
                      </button>
                    </td>
                    <td>{row.action}</td>
                    <td>{row.location}</td>
                    <td>{row.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        open={openDef !== null && !contentOpen}
        title={openDef ? openDef.title ?? openDef.label : ''}
        onClose={closeTypeDialog}
        width={540}
        footer={
          openDef ? (
            <div className="block-pages-footer">
              <Button
                variant="danger"
                icon={<Trash2 size={14} />}
                onClick={() => void deleteContent()}
                disabled={offline || openDef.array}
                title={
                  openDef.array
                    ? isEnglish
                      ? 'GlobalProtect custom page arrays are not editable here.'
                      : 'GlobalProtect 自定义页面数组不能在此编辑。'
                    : undefined
                }
              >
                {isEnglish ? 'Delete' : '删除'}
              </Button>
              <Button
                variant="secondary"
                icon={<Upload size={14} />}
                onClick={() => fileInputRef.current?.click()}
                disabled={offline || openDef.array}
              >
                {isEnglish ? 'Import' : '导入'}
              </Button>
              <Button
                variant="secondary"
                icon={<Download size={14} />}
                onClick={() =>
                  downloadTextFile(
                    `${openDef.element}.html`,
                    pageText(openDef, base),
                    'text/html;charset=utf-8'
                  )
                }
              >
                {isEnglish ? 'Export' : '导出'}
              </Button>
              <Button variant="primary" onClick={closeTypeDialog}>
                {isEnglish ? 'Close' : '关闭'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {openDef ? (
          <div className="block-pages-type-dialog">
            <div className="table-wrap">
              <table className="data-table block-pages-locations">
                <thead>
                  <tr>
                    <th style={{ width: 42 }}>
                      <Checkbox
                        checked={false}
                        readOnly
                        disabled
                        aria-label={isEnglish ? 'Select' : '选择'}
                      />
                    </th>
                    <th>{isEnglish ? 'Location' : '位置'}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <Checkbox
                        checked={false}
                        readOnly
                        disabled
                        aria-label={isEnglish ? 'Select Predefined' : '选择预定义'}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="link-cell"
                        onClick={openContentDialog}
                        title={isEnglish ? 'Open page content' : '打开页面内容'}
                      >
                        {isEnglish ? 'Predefined' : '预定义'}
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="block-pages-help">
              {isEnglish
                ? 'Click the location row to view or edit the page content.'
                : '点击位置行可查看或编辑页面内容。'}
            </p>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={openDef !== null && contentOpen}
        title={
          openDef
            ? `${openDef.title ?? openDef.label}${isEnglish ? ' - Content' : ' - 内容'}`
            : ''
        }
        onClose={() => {
          setContentOpen(false)
          setFormError('')
        }}
        width={760}
        footer={
          openDef ? (
            <div className="block-pages-footer">
              <Button
                variant="secondary"
                onClick={() => {
                  setContentOpen(false)
                  setFormError('')
                }}
                disabled={saving}
              >
                {isEnglish ? 'Back' : '返回'}
              </Button>
              <Button
                variant="primary"
                loading={saving}
                disabled={saving || offline || openDef.array}
                onClick={() => void saveContent()}
              >
                {isEnglish ? 'Save' : '保存'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {openDef ? (
          <div className="block-pages-content-dialog">
            {openDef.array ? (
              <Notice tone="warning">
                {isEnglish
                  ? 'GlobalProtect custom pages are array entries and cannot be edited from this page yet.'
                  : 'GlobalProtect 自定义页面使用数组条目，当前页面尚不支持在此编辑。'}
              </Notice>
            ) : null}
            <Textarea
              className="block-pages-content-input"
              value={draft}
              readOnly={openDef.array}
              rows={16}
              spellCheck={false}
              aria-label={isEnglish ? 'Page content' : '页面内容'}
              onChange={(event) => setDraft(event.target.value)}
            />
            {formError ? <Notice tone="danger">{formError}</Notice> : null}
          </div>
        ) : null}
      </Modal>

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
