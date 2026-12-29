import type { JSX, ReactNode } from 'react'
import { Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Upload } from 'lucide-react'
import { useApp } from '../../lib/app-context'
import { messageOf, unwrap } from '../../lib/api'
import { isMissingNodeError, parseConfigResponse, type SchemaNode } from '../../lib/configSchema'
import {
  BulkImportError,
  buildBulkImportExample,
  describeBulkScope,
  loadPanosSchema,
  parseBulkEntries,
  resolveBulkImportPage,
  scopeLabel,
  serializeBulkEntry
} from '../../lib/bulkImport'
import {
  CwActionBar,
  CwActionBarExtrasContext,
  CwDialog,
  CwFormRow,
  type CwAction
} from './CwKit'
import './CwBulkImport.css'

function errorText(error: unknown, isEnglish: boolean): string {
  if (error instanceof BulkImportError) {
    switch (error.code) {
      case 'empty':
        return isEnglish ? 'Paste one or more XML entries first.' : '请先粘贴一个或多个 XML 条目。'
      case 'doctype':
        return isEnglish ? 'DOCTYPE and ENTITY declarations are not allowed.' : '不允许使用 DOCTYPE 或 ENTITY 声明。'
      case 'malformed':
        return isEnglish ? `Malformed XML${error.detail ? `: ${error.detail}` : '.'}` : `XML 格式错误${error.detail ? `：${error.detail}` : '。'}`
      case 'root':
        return isEnglish
          ? `Expected <entries> or a single <entry> root${error.detail ? ` (${error.detail})` : '.'}`
          : `根元素必须为 <entries> 或单个 <entry>${error.detail ? `（${error.detail}）` : '。'}`
      case 'no-entries':
        return isEnglish ? 'The <entries> block does not contain any <entry> elements.' : '<entries> 中没有任何 <entry> 元素。'
      case 'entry-name':
        return isEnglish ? 'Every <entry> needs a non-empty name attribute.' : '每个 <entry> 都必须包含非空的 name 属性。'
      case 'duplicate-name':
        return isEnglish
          ? `Duplicate entry name${error.detail ? ` “${error.detail}”` : ''}. Each name may appear only once.`
          : `条目名称重复${error.detail ? `“${error.detail}”` : ''}，每个名称只能出现一次。`
      default:
        return isEnglish ? 'Invalid XML input.' : 'XML 输入无效。'
    }
  }
  return messageOf(error)
}

/**
 * Classic-mode provider for Objects/Policies bulk XML import.
 *
 * It owns the import/example dialogs, derives the active page from the current
 * route, injects two actions into every CwActionBar through context, writes
 * entries to candidate configuration with `api:raw` `set`, and remounts the
 * current page content after a successful import so its list reloads.
 */
export function CwBulkImportProvider({ children }: { children: ReactNode }): JSX.Element {
  const { route, language, session, offline, notify } = useApp()
  const isEnglish = language === 'en'
  const vsys = (session.vsys ?? '').trim() || 'vsys1'
  const pageInfo = useMemo(() => resolveBulkImportPage(route), [route])
  const scopes = pageInfo?.scopes ?? []

  const [scopeIndex, setScopeIndex] = useState(0)
  const [importOpen, setImportOpen] = useState(false)
  const [exampleOpen, setExampleOpen] = useState(false)
  const [text, setText] = useState('')
  const [showInlineExample, setShowInlineExample] = useState(false)
  const [schemaRoot, setSchemaRoot] = useState<SchemaNode | null>(null)
  const [schemaLoading, setSchemaLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const schemaRequestedRef = useRef(false)

  const safeScopeIndex = Math.min(scopeIndex, Math.max(scopes.length - 1, 0))
  const activeScope = scopes[safeScopeIndex] ?? null
  const scopeInfo = activeScope ? describeBulkScope(activeScope, vsys) : null

  // Route change: close dialogs, clear stale input/errors and reset the scope.
  useEffect(() => {
    setScopeIndex(0)
    setImportOpen(false)
    setExampleOpen(false)
    setText('')
    setShowInlineExample(false)
    setError('')
  }, [pageInfo?.pageId])

  useEffect(() => {
    if (!importOpen && !exampleOpen) return
    if (schemaRequestedRef.current) return
    schemaRequestedRef.current = true
    setSchemaLoading(true)
    void loadPanosSchema().then((root) => {
      setSchemaRoot(root)
      setSchemaLoading(false)
    })
  }, [importOpen, exampleOpen])

  const parsed = useMemo(() => {
    if (!text.trim()) return { entries: null as ReturnType<typeof parseBulkEntries> | null, error: '' }
    try {
      return { entries: parseBulkEntries(text), error: '' }
    } catch (parseError) {
      return { entries: null, error: errorText(parseError, isEnglish) }
    }
  }, [text, isEnglish])

  const example = useMemo(() => {
    if (!pageInfo || !activeScope) return null
    return buildBulkImportExample({
      pageId: pageInfo.pageId,
      scope: activeScope,
      vsys,
      isEnglish,
      schemaRoot
    })
  }, [pageInfo, activeScope, vsys, isEnglish, schemaRoot])

  const pageTitle = pageInfo ? (isEnglish ? pageInfo.page.title : pageInfo.page.titleZh || pageInfo.page.title) : ''

  const clearFeedback = useCallback((): void => {
    setError('')
    setCopied(false)
  }, [])

  const openImport = useCallback((): void => {
    clearFeedback()
    setImportOpen(true)
  }, [clearFeedback])

  const openExample = useCallback((): void => {
    clearFeedback()
    setExampleOpen(true)
  }, [clearFeedback])

  const closeImport = useCallback((): void => {
    if (busy) return
    setImportOpen(false)
    setShowInlineExample(false)
    setError('')
  }, [busy])

  const closeExample = useCallback((): void => {
    setExampleOpen(false)
    setCopied(false)
  }, [])

  const copyText = useCallback(async (value: string): Promise<void> => {
    try {
      if (window.pa?.writeClipboardText) {
        await unwrap(window.pa.writeClipboardText(value))
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(value)
      }
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch (copyError) {
      notify(messageOf(copyError), 'error')
    }
  }, [notify])

  const runImport = useCallback(async (): Promise<void> => {
    if (!pageInfo || !activeScope || busy) return
    if (offline) {
      setError(isEnglish ? 'Offline: import is disabled until the device reconnects.' : '当前离线：设备重新连接后才能导入。')
      return
    }
    if (!scopeInfo?.xpath || !scopeInfo.steps) {
      setError(isEnglish ? 'This scope cannot be mapped to a collection XPath.' : '无法将该作用域解析为集合 XPath。')
      return
    }
    let entries: ReturnType<typeof parseBulkEntries>
    try {
      entries = parseBulkEntries(text)
    } catch (parseError) {
      setError(errorText(parseError, isEnglish))
      return
    }
    setBusy(true)
    setError('')
    const collection = scopeInfo.xpath
    const steps = scopeInfo.steps
    try {
      // Reject names that already exist in the target collection. Import is an
      // additive operation; overwriting existing objects silently would be unsafe.
      let existingNames: string[] = []
      try {
        const response = await unwrap(window.pa.executeRawApi({ action: 'get', xpath: collection }))
        const node = parseConfigResponse(response.raw, steps)
        existingNames = (node?.children ?? [])
          .filter((child) => child.tag === 'entry' && Boolean(child.attributes.name))
          .map((child) => child.attributes.name ?? '')
      } catch (loadError) {
        if (!isMissingNodeError(loadError)) throw loadError
      }
      const existingKeys = new Set(existingNames.map((name) => name.toLowerCase()))
      const conflict = entries.find((entry) => existingKeys.has((entry.attributes.name ?? '').toLowerCase()))
      if (conflict) {
        const name = conflict.attributes.name ?? ''
        setError(isEnglish
          ? `Entry “${name}” already exists in ${pageTitle}. Rename it or remove it from the pasted list.`
          : `${pageTitle}中已存在条目“${name}”。请重命名或从粘贴内容中移除该条目。`)
        return
      }

      let imported = 0
      let failure: unknown = null
      for (const entry of entries) {
        try {
          await unwrap(window.pa.executeRawApi({
            action: 'set',
            xpath: collection,
            element: serializeBulkEntry(entry)
          }))
          imported += 1
        } catch (writeError) {
          failure = writeError
          break
        }
      }

      if (imported > 0) setRefreshKey((value) => value + 1)

      if (failure) {
        setError(isEnglish
          ? `Imported ${imported} of ${entries.length} entries, then failed: ${messageOf(failure)}`
          : `已导入 ${imported}/${entries.length} 个条目，随后失败：${messageOf(failure)}`)
        notify(isEnglish
          ? `${imported} of ${entries.length} entries imported; the rest failed.`
          : `已导入 ${imported}/${entries.length} 个条目，其余导入失败。`, 'error')
        return
      }

      notify(isEnglish
        ? `Imported ${imported} entr${imported === 1 ? 'y' : 'ies'} into the candidate configuration (not committed).`
        : `已导入 ${imported} 个条目到候选配置（尚未提交）。`, 'success')
      setImportOpen(false)
      setShowInlineExample(false)
      setText('')
      setError('')
    } catch (importError) {
      setError(`${isEnglish ? 'Import failed: ' : '导入失败：'}${messageOf(importError)}`)
    } finally {
      setBusy(false)
    }
  }, [pageInfo, activeScope, busy, offline, isEnglish, scopeInfo, text, pageTitle, notify])

  const injectedActions = useMemo<CwAction[]>(() => {
    if (!pageInfo) return []
    return [
      {
        key: 'cw-bulk-import',
        label: isEnglish ? 'Bulk Import' : '批量导入',
        icon: <Upload size={14} />,
        onClick: openImport,
        disabled: offline || busy
      },
      {
        key: 'cw-text-example',
        label: isEnglish ? 'Text Example' : '文本示例',
        icon: <FileText size={14} />,
        onClick: openExample
      }
    ]
  }, [pageInfo, isEnglish, offline, busy, openImport, openExample])

  const importConfirmDisabled = offline || busy || !scopeInfo?.xpath || !parsed.entries || parsed.entries.length === 0

  const inlineExample = (
    <div className="cwui-bulk-example-panel">
      <div className="cwui-bulk-example-head">
        <span>{isEnglish ? 'Example for this page and scope' : '当前页面与作用域的示例'}</span>
        <button type="button" className="cwui-btn" onClick={() => void copyText(example?.xml ?? '')} disabled={!example}>
          {copied ? (isEnglish ? 'Copied' : '已复制') : (isEnglish ? 'Copy' : '复制')}
        </button>
      </div>
      <pre className="cwui-bulk-example-code">{schemaLoading && !example ? (isEnglish ? 'Loading schema…' : '正在加载架构…') : (example?.xml ?? '')}</pre>
    </div>
  )

  return (
    <CwActionBarExtrasContext.Provider value={injectedActions}>
      <Fragment key={refreshKey}>{children}</Fragment>
      {importOpen ? (
        <CwDialog
          title={isEnglish ? 'Bulk Import' : '批量导入'}
          isEnglish={isEnglish}
          width={860}
          className="cwui-bulk-import-dialog"
          onCancel={closeImport}
          onConfirm={() => void runImport()}
          confirmDisabled={importConfirmDisabled}
          confirmLabel={busy ? (isEnglish ? 'Importing…' : '正在导入…') : (isEnglish ? 'Import' : '导入')}
          cancelLabel={isEnglish ? 'Cancel' : '取消'}
        >
          <div className="cwui-form cwui-bulk-import-form">
            <CwFormRow label={isEnglish ? 'Page' : '页面'}>
              <span className="cwui-bulk-page-title">{pageTitle}</span>
            </CwFormRow>
            {scopes.length > 1 ? (
              <CwFormRow label={isEnglish ? 'Scope' : '作用域'}>
                <select
                  className="cwui-select"
                  value={safeScopeIndex}
                  disabled={busy}
                  aria-label={isEnglish ? 'Import scope' : '导入作用域'}
                  onChange={(event) => { setScopeIndex(Number(event.target.value)); setError('') }}
                >
                  {scopes.map((scope, index) => (
                    <option key={`${scope.schema}-${index}`} value={index}>{scopeLabel(scope, isEnglish)}</option>
                  ))}
                </select>
              </CwFormRow>
            ) : null}
            <CwFormRow label={isEnglish ? 'Target' : '目标路径'}>
              <code className="cwui-bulk-xpath">{scopeInfo?.xpath ?? (isEnglish ? 'Unresolved' : '无法解析')}</code>
            </CwFormRow>
            <div className={`cwui-bulk-note ${offline ? 'is-warn' : ''}`}>
              {offline
                ? (isEnglish ? 'Offline: import is disabled until the device reconnects.' : '当前离线：设备重新连接后才能导入。')
                : (isEnglish
                  ? 'Entries are written to the candidate configuration one by one. They do not take effect until you commit. Existing names are rejected; other entries and unknown fields are preserved.'
                  : '条目会逐个写入候选配置，提交后才会生效。已存在的名称会被拒绝；其他条目和未知字段保持不变。')}
            </div>
            <CwFormRow label={isEnglish ? 'XML' : 'XML'}>
              <textarea
                className="cwui-textarea cwui-bulk-textarea"
                value={text}
                spellCheck={false}
                disabled={busy}
                aria-label={isEnglish ? 'Bulk import XML' : '批量导入 XML'}
                placeholder={isEnglish
                  ? '<entries>\n  <entry name="example-1">...\n  </entry>\n</entries>'
                  : '<entries>\n  <entry name="example-1">...\n  </entry>\n</entries>'}
                onChange={(event) => { setText(event.target.value); setError('') }}
              />
            </CwFormRow>
            <div className="cwui-bulk-meta">
              <span className={parsed.error ? 'cwui-bulk-count is-error' : 'cwui-bulk-count'}>
                {parsed.error
                  ? parsed.error
                  : parsed.entries
                    ? (isEnglish ? `${parsed.entries.length} entr${parsed.entries.length === 1 ? 'y' : 'ies'} ready` : `已解析 ${parsed.entries.length} 个条目`)
                    : (isEnglish ? 'Accepts <entries><entry name="…">…</entry></entries> or a single <entry name="…">…</entry>' : '支持 <entries><entry name="…">…</entry></entries> 或单个 <entry name="…">…</entry>')}
              </span>
              <span className="cwui-bulk-meta-actions">
                <button
                  type="button"
                  className="cwui-btn"
                  aria-expanded={showInlineExample}
                  onClick={() => { setShowInlineExample((value) => !value); clearFeedback() }}
                >
                  {isEnglish ? 'Text Example' : '文本示例'}
                </button>
                {text ? (
                  <button type="button" className="cwui-btn" disabled={busy} onClick={() => { setText(''); setError('') }}>
                    {isEnglish ? 'Clear' : '清空'}
                  </button>
                ) : null}
              </span>
            </div>
            {error ? <div className="cwui-form-error">{error}</div> : null}
            {showInlineExample ? inlineExample : null}
          </div>
        </CwDialog>
      ) : null}

      {exampleOpen ? (
        <CwDialog
          title={isEnglish ? 'Text Example' : '文本示例'}
          isEnglish={isEnglish}
          width={860}
          className="cwui-bulk-example-dialog"
          onCancel={closeExample}
          onConfirm={closeExample}
          footer={(
            <>
              <button type="button" className="cwui-btn cwui-btn-primary" onClick={() => void copyText(example?.xml ?? '')} disabled={!example}>
                {copied ? (isEnglish ? 'Copied' : '已复制') : (isEnglish ? 'Copy Example' : '复制示例')}
              </button>
              <button type="button" className="cwui-btn" onClick={closeExample}>{isEnglish ? 'Close' : '关闭'}</button>
            </>
          )}
        >
          <div className="cwui-form cwui-bulk-example-form">
            <CwFormRow label={isEnglish ? 'Page' : '页面'}>
              <span className="cwui-bulk-page-title">{pageTitle}</span>
            </CwFormRow>
            {scopes.length > 1 ? (
              <CwFormRow label={isEnglish ? 'Scope' : '作用域'}>
                <select
                  className="cwui-select"
                  value={safeScopeIndex}
                  aria-label={isEnglish ? 'Example scope' : '示例作用域'}
                  onChange={(event) => { setScopeIndex(Number(event.target.value)); setCopied(false) }}
                >
                  {scopes.map((scope, index) => (
                    <option key={`${scope.schema}-${index}`} value={index}>{scopeLabel(scope, isEnglish)}</option>
                  ))}
                </select>
              </CwFormRow>
            ) : null}
            <CwFormRow label={isEnglish ? 'Target' : '目标路径'}>
              <code className="cwui-bulk-xpath">{scopeInfo?.xpath ?? (isEnglish ? 'Unresolved' : '无法解析')}</code>
            </CwFormRow>
            <div className="cwui-bulk-note">
              {isEnglish
                ? 'Use this format to import multiple objects at once. Entries are written to the candidate configuration and are not committed automatically. Replace placeholder names and values before importing; examples never contain saved secrets.'
                : '使用此格式可一次导入多个对象。条目会写入候选配置，不会自动提交。导入前请替换示例中的占位名称和值；示例不包含任何已保存的密钥。'}
            </div>
            <div className="cwui-bulk-example-head">
              <span>{example?.source === 'curated' ? (isEnglish ? 'Curated example' : '精选示例') : (isEnglish ? 'Generated from the PAN-OS schema' : '根据 PAN-OS 架构生成')}</span>
              <button type="button" className="cwui-btn" onClick={() => void copyText(example?.xml ?? '')} disabled={!example}>
                {copied ? (isEnglish ? 'Copied' : '已复制') : (isEnglish ? 'Copy' : '复制')}
              </button>
            </div>
            <pre className="cwui-bulk-example-code">{schemaLoading && !example ? (isEnglish ? 'Loading schema…' : '正在加载架构…') : (example?.xml ?? '')}</pre>
            <div className="cwui-bulk-fields">
              <div className="cwui-bulk-fields-block">
                <div className="cwui-bulk-fields-title">{isEnglish ? 'Required fields' : '必填字段'}</div>
                <p className="cwui-bulk-fields-text">
                  {schemaLoading && !example?.fields.required.length
                    ? (isEnglish ? 'Loading schema…' : '正在加载架构…')
                    : example?.fields.required.length
                      ? example.fields.required.join(', ')
                      : (isEnglish ? 'None at the top level; only the entry name is required.' : '顶层没有必填字段；仅 entry 名称必填。')}
                </p>
              </div>
              <div className="cwui-bulk-fields-block">
                <div className="cwui-bulk-fields-title">{isEnglish ? 'Optional fields' : '可选字段'}</div>
                <p className="cwui-bulk-fields-text">
                  {example?.fields.optional.length
                    ? example.fields.optional.join(', ')
                    : (isEnglish ? 'None listed by the schema.' : '架构中未列出可选字段。')}
                </p>
              </div>
            </div>
            <p className="cwui-bulk-explain">
              {isEnglish
                ? 'Required fields must be present in every entry. Optional fields may be omitted; the example includes a small selection to show their shape. Nested required fields are generated from the PAN-OS schema, and unknown fields you paste are preserved.'
                : '每个条目都必须包含必填字段；可选字段可以省略，示例中仅选取少量可选字段展示其结构。嵌套的必填字段根据 PAN-OS 架构生成，粘贴内容中的未知字段会原样保留。'}
            </p>
          </div>
        </CwDialog>
      ) : null}
    </CwActionBarExtrasContext.Provider>
  )
}

/**
 * Fallback bottom action bar for classic Objects pages whose shared grid renders
 * no CwActionBar at all (currently the SD-WAN profile pages). It reuses the
 * same injected actions so the buttons sit in the page's bottom action area.
 */
export function CwBulkImportFallbackLayout({ children }: { children: ReactNode }): JSX.Element {
  const extras = useContext(CwActionBarExtrasContext)
  return (
    <div className="cwui-bulk-fallback-layout">
      {children}
      {extras && extras.length > 0 ? <CwActionBar actions={[]} /> : null}
    </div>
  )
}
