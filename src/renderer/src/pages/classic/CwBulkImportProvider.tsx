import type { JSX, ReactNode } from 'react'
import { Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Upload } from 'lucide-react'
import { useApp } from '../../lib/app-context'
import { messageOf, unwrap } from '../../lib/api'
import { isMissingNodeError, parseConfigResponse, type SchemaNode } from '../../lib/configSchema'
import {
  buildBulkImportExample,
  bulkImportErrorMessage,
  describeBulkScope,
  isLegacyXmlBulkImportInput,
  loadPanosSchema,
  parseBulkEntries,
  parseCsvEntries,
  resolveBulkImportPage,
  resolveScopeEntrySchema,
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

function csvSyntaxNote(isEnglish: boolean): string {
  return isEnglish
    ? 'CSV format: one row per entry; the first row is the header and must include a "name" column. Other columns are XML field paths such as "protocol.tcp.port". Separate multiple values in one cell with ";" (write "\\;" for a literal semicolon and "\\\\" for a backslash), and index arrays of entries such as "rules[0].@name". Use "yes" for an empty branch; cells are trimmed and empty cells are omitted.'
    : 'CSV 格式：每行一个条目，第一行为表头且必须包含 name 列。其他列为 XML 字段路径，例如 protocol.tcp.port。一个单元格中的多个值用 ; 分隔（分号写作 \\;，反斜杠写作 \\\\），条目数组使用索引，例如 rules[0].@name。空分支填 yes；单元格会被去除首尾空白，空单元格会被忽略。'
}

/**
 * Classic-mode provider for Objects/Policies bulk CSV import.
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
  const [schemaFailed, setSchemaFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const schemaRequestedRef = useRef(false)

  const safeScopeIndex = Math.min(scopeIndex, Math.max(scopes.length - 1, 0))
  const activeScope = scopes[safeScopeIndex] ?? null
  const scopeInfo = activeScope ? describeBulkScope(activeScope, vsys) : null
  const entryNode = useMemo(
    () => (activeScope && schemaRoot ? resolveScopeEntrySchema(schemaRoot, activeScope, vsys) : null),
    [activeScope, schemaRoot, vsys]
  )
  const schemaReady = schemaRoot !== null || schemaFailed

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
    void loadPanosSchema().then((root) => {
      setSchemaRoot(root)
      setSchemaFailed(root === null)
    })
  }, [importOpen, exampleOpen])

  const parsed = useMemo(() => {
    if (!text.replace(/^\uFEFF/, '').trim()) {
      return { entries: null as ReturnType<typeof parseBulkEntries> | null, error: '' }
    }
    // XML remains an undocumented legacy fallback for previously saved text.
    if (isLegacyXmlBulkImportInput(text)) {
      try {
        return { entries: parseBulkEntries(text), error: '' }
      } catch (parseError) {
        return { entries: null, error: bulkImportErrorMessage(parseError, isEnglish) }
      }
    }
    if (!schemaReady) return { entries: null, error: '' }
    try {
      return { entries: parseCsvEntries(text, entryNode), error: '' }
    } catch (parseError) {
      return { entries: null, error: bulkImportErrorMessage(parseError, isEnglish) }
    }
  }, [text, isEnglish, schemaReady, entryNode])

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
      if (isLegacyXmlBulkImportInput(text)) {
        entries = parseBulkEntries(text)
      } else {
        if (!schemaReady) {
          setError(isEnglish ? 'Loading the local schema…' : '正在加载本地架构…')
          return
        }
        entries = parseCsvEntries(text, entryNode)
      }
    } catch (parseError) {
      setError(bulkImportErrorMessage(parseError, isEnglish))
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
  }, [pageInfo, activeScope, busy, offline, isEnglish, scopeInfo, text, pageTitle, notify, schemaReady, entryNode])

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
        key: 'cw-csv-example',
        label: isEnglish ? 'CSV Example' : 'CSV 示例',
        icon: <FileText size={14} />,
        onClick: openExample
      }
    ]
  }, [pageInfo, isEnglish, offline, busy, openImport, openExample])

  const importConfirmDisabled =
    offline || busy || !schemaReady || !scopeInfo?.xpath || !parsed.entries || parsed.entries.length === 0
  const exampleCsv = example?.csv ?? ''
  const exampleCode = !schemaReady
    ? (isEnglish ? 'Loading schema…' : '正在加载架构…')
    : exampleCsv || (isEnglish ? 'No CSV example is available for this scope.' : '当前作用域没有可用的 CSV 示例。')

  const inlineExample = (
    <div className="cwui-bulk-example-panel">
      <div className="cwui-bulk-example-head">
        <span>{isEnglish ? 'CSV example for this page and scope' : '当前页面与作用域的 CSV 示例'}</span>
        <button type="button" className="cwui-btn" onClick={() => void copyText(exampleCsv)} disabled={!exampleCsv}>
          {copied ? (isEnglish ? 'Copied' : '已复制') : (isEnglish ? 'Copy' : '复制')}
        </button>
      </div>
      <pre className="cwui-bulk-example-code">{exampleCode}</pre>
      <div className="cwui-bulk-note">{csvSyntaxNote(isEnglish)}</div>
    </div>
  )

  return (
    <CwActionBarExtrasContext.Provider value={injectedActions}>
      <Fragment key={refreshKey}>{children}</Fragment>
      {importOpen ? (
        <CwDialog
          title={isEnglish ? 'Bulk Import (CSV)' : '批量导入（CSV）'}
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
                  ? 'Entries are written to the candidate configuration one by one. They do not take effect until you commit. Existing names are rejected, and CSV columns are validated against the local schema before anything is written.'
                  : '条目会逐个写入候选配置，提交后才会生效。已存在的名称会被拒绝；写入前会按本地架构校验所有 CSV 列。')}
            </div>
            <CwFormRow label="CSV">
              <textarea
                className="cwui-textarea cwui-bulk-textarea"
                value={text}
                spellCheck={false}
                disabled={busy}
                aria-label={isEnglish ? 'Bulk import CSV' : '批量导入 CSV'}
                placeholder={isEnglish
                  ? 'name,ip-netmask,description,tag\nexample-web-server,10.0.0.10/32,Example web server,web;prod'
                  : 'name,ip-netmask,description,tag\nexample-web-server,10.0.0.10/32,示例 Web 服务器,web;prod'}
                onChange={(event) => { setText(event.target.value); setError('') }}
              />
            </CwFormRow>
            <div className="cwui-bulk-meta">
              <span className={parsed.error ? 'cwui-bulk-count is-error' : 'cwui-bulk-count'}>
                {parsed.error
                  ? parsed.error
                  : parsed.entries
                    ? (isEnglish ? `${parsed.entries.length} entr${parsed.entries.length === 1 ? 'y' : 'ies'} ready` : `已解析 ${parsed.entries.length} 个条目`)
                    : text.trim() && !isLegacyXmlBulkImportInput(text) && !schemaReady
                      ? (isEnglish ? 'Loading schema…' : '正在加载架构…')
                      : (isEnglish
                        ? 'One row per entry; the first row is the header with a name column.'
                        : '每行一个条目；第一行为包含 name 列的表头。')}
              </span>
              <span className="cwui-bulk-meta-actions">
                <button
                  type="button"
                  className="cwui-btn"
                  aria-expanded={showInlineExample}
                  onClick={() => { setShowInlineExample((value) => !value); clearFeedback() }}
                >
                  {isEnglish ? 'CSV Example' : 'CSV 示例'}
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
          title={isEnglish ? 'CSV Example' : 'CSV 示例'}
          isEnglish={isEnglish}
          width={860}
          className="cwui-bulk-example-dialog"
          onCancel={closeExample}
          onConfirm={closeExample}
          footer={(
            <>
              <button type="button" className="cwui-btn cwui-btn-primary" onClick={() => void copyText(exampleCsv)} disabled={!exampleCsv}>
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
              <span>{example?.source === 'curated' ? (isEnglish ? 'Curated CSV example' : '精选 CSV 示例') : (isEnglish ? 'CSV generated from the PAN-OS schema' : '根据 PAN-OS 架构生成的 CSV')}</span>
              <button type="button" className="cwui-btn" onClick={() => void copyText(exampleCsv)} disabled={!exampleCsv}>
                {copied ? (isEnglish ? 'Copied' : '已复制') : (isEnglish ? 'Copy' : '复制')}
              </button>
            </div>
            <pre className="cwui-bulk-example-code">{exampleCode}</pre>
            <div className="cwui-bulk-note">{csvSyntaxNote(isEnglish)}</div>
            <div className="cwui-bulk-fields">
              <div className="cwui-bulk-fields-block">
                <div className="cwui-bulk-fields-title">{isEnglish ? 'Required fields' : '必填字段'}</div>
                <p className="cwui-bulk-fields-text">
                  {!schemaReady
                    ? (isEnglish ? 'Loading schema…' : '正在加载架构…')
                    : example?.fields.required.length
                      ? example.fields.required.join(', ')
                      : exampleCsv
                        ? (isEnglish ? 'None at the top level; only the entry name is required.' : '顶层没有必填字段；仅 entry 名称必填。')
                        : (isEnglish ? 'Schema unavailable.' : '架构不可用。')}
                </p>
              </div>
              <div className="cwui-bulk-fields-block">
                <div className="cwui-bulk-fields-title">{isEnglish ? 'Optional fields' : '可选字段'}</div>
                <p className="cwui-bulk-fields-text">
                  {example?.fields.optional.length
                    ? example.fields.optional.join(', ')
                    : !schemaReady
                      ? (isEnglish ? 'Loading schema…' : '正在加载架构…')
                      : (isEnglish ? 'None listed by the schema.' : '架构中未列出可选字段。')}
                </p>
              </div>
            </div>
            <p className="cwui-bulk-explain">
              {isEnglish
                ? 'Required fields must be present in every entry. Optional fields may be omitted; the example includes a small selection to show their shape. CSV columns map directly to PAN-OS fields: unknown columns and conflicting branches are rejected, and empty cells are left out.'
                : '每个条目都必须包含必填字段；可选字段可以省略，示例仅展示少量可选字段。CSV 列直接对应 PAN-OS 字段：未知列和冲突分支会被拒绝，空单元格会被忽略。'}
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
