import type { JSX, ReactNode } from 'react'
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, FileText, Upload } from 'lucide-react'
import { useApp } from '../lib/app-context'
import { messageOf, unwrap } from '../lib/api'
import {
  isMissingNodeError,
  parseConfigResponse,
  type SchemaNode,
  type XmlElement
} from '../lib/configSchema'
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
  serializeBulkEntry,
  type BulkImportExample
} from '../lib/bulkImport'
import {
  NativeBulkImportHeaderContext,
  type NativeBulkImportHeaderActions
} from '../lib/nativeBulkImportContext'
import {
  Button,
  Field,
  Modal,
  Notice,
  SelectInput,
  SkeletonRows,
  Textarea
} from '../components/ui'
import './NativeBulkImport.css'

function parseImportText(text: string, entryNode: SchemaNode | null): XmlElement[] {
  if (isLegacyXmlBulkImportInput(text)) return parseBulkEntries(text)
  return parseCsvEntries(text, entryNode)
}

/**
 * Native-mode Objects/Policies CSV bulk import.
 *
 * The provider supplies page-header actions through a context consumed by the
 * native `PageHeader`, so every native Objects/Policies page gets the import
 * entry without page-specific wiring. After an import it remounts the current
 * page so the page's own list loader fetches the new candidate config.
 */
export function NativeBulkImportProvider({ children }: { children: ReactNode }): JSX.Element {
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

  const safeScopeIndex = Math.min(scopeIndex, Math.max(scopes.length - 1, 0))
  const activeScope = scopes[safeScopeIndex] ?? null
  const scopeInfo = activeScope ? describeBulkScope(activeScope, vsys) : null
  const pageTitle = pageInfo
    ? isEnglish ? pageInfo.page.title : pageInfo.page.titleZh || pageInfo.page.title
    : ''

  useEffect(() => {
    setScopeIndex(0)
    setImportOpen(false)
    setExampleOpen(false)
    setText('')
    setShowInlineExample(false)
    setError('')
    setCopied(false)
  }, [pageInfo?.pageId])

  useEffect(() => {
    if ((!importOpen && !exampleOpen) || schemaRoot) return
    let cancelled = false
    setSchemaLoading(true)
    void loadPanosSchema()
      .then((root) => {
        if (cancelled) return
        setSchemaRoot(root)
      })
      .finally(() => {
        if (!cancelled) setSchemaLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [exampleOpen, importOpen, schemaRoot])

  const entryNode = useMemo(
    () => (schemaRoot && activeScope ? resolveScopeEntrySchema(schemaRoot, activeScope, vsys) : null),
    [activeScope, schemaRoot, vsys]
  )

  const example = useMemo<BulkImportExample | null>(() => {
    if (!pageInfo || !activeScope) return null
    return buildBulkImportExample({
      pageId: pageInfo.pageId,
      scope: activeScope,
      vsys,
      isEnglish,
      schemaRoot
    })
  }, [activeScope, isEnglish, pageInfo, schemaRoot, vsys])

  const parsed = useMemo<{ entries: XmlElement[] | null; error: string }>(() => {
    if (!text.trim()) return { entries: null, error: '' }
    if (isLegacyXmlBulkImportInput(text)) {
      try {
        return { entries: parseBulkEntries(text), error: '' }
      } catch (parseError) {
        return { entries: null, error: bulkImportErrorMessage(parseError, isEnglish) }
      }
    }
    if (schemaLoading) return { entries: null, error: '' }
    if (!entryNode) {
      return {
        entries: null,
        error: isEnglish
          ? 'CSV import requires the local PAN-OS schema for this page and scope.'
          : 'CSV 导入需要当前页面与作用域的本地 PAN-OS 架构。'
      }
    }
    try {
      return { entries: parseCsvEntries(text, entryNode), error: '' }
    } catch (parseError) {
      return { entries: null, error: bulkImportErrorMessage(parseError, isEnglish) }
    }
  }, [entryNode, isEnglish, schemaLoading, text])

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
    if (!pageInfo || !activeScope || busy || !scopeInfo?.xpath || !scopeInfo.steps) return
    if (offline) {
      setError(isEnglish ? 'Offline: import is disabled until the device reconnects.' : '当前离线：设备重新连接后才能导入。')
      return
    }
    let entries: XmlElement[]
    try {
      entries = parseImportText(text, entryNode)
    } catch (parseError) {
      setError(bulkImportErrorMessage(parseError, isEnglish))
      return
    }
    setBusy(true)
    setError('')
    const collection = scopeInfo.xpath
    const steps = scopeInfo.steps
    try {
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
  }, [activeScope, busy, entryNode, isEnglish, notify, offline, pageInfo, pageTitle, scopeInfo, text])

  const headerActions = useMemo<NativeBulkImportHeaderActions | null>(() => {
    if (!pageInfo) return null
    return {
      actions: (
        <>
          <Button
            variant="secondary"
            size="sm"
            icon={<Upload size={14} aria-hidden="true" />}
            disabled={offline || busy}
            onClick={() => {
              setError('')
              setImportOpen(true)
            }}
            title={isEnglish ? 'Import objects from CSV' : '从 CSV 批量导入对象'}
          >
            {isEnglish ? 'Bulk Import' : '批量导入'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon={<FileText size={14} aria-hidden="true" />}
            onClick={() => {
              setError('')
              setExampleOpen(true)
            }}
            title={isEnglish ? 'Show this page’s CSV example' : '查看当前页面的 CSV 示例'}
          >
            {isEnglish ? 'CSV Example' : 'CSV 示例'}
          </Button>
        </>
      )
    }
  }, [busy, isEnglish, offline, pageInfo])

  const importDisabled =
    offline ||
    busy ||
    schemaLoading ||
    !scopeInfo?.xpath ||
    !parsed.entries ||
    parsed.entries.length === 0

  const pageMeta = (
    <div className="native-bulk-import-page-meta">
      <div>
        <span>{isEnglish ? 'Page' : '页面'}</span>
        <strong>{pageTitle}</strong>
      </div>
      {scopes.length > 1 ? (
        <Field
          label={isEnglish ? 'Scope' : '作用域'}
          htmlFor="native-bulk-import-scope"
          className="native-bulk-import-scope"
        >
          <SelectInput
            id="native-bulk-import-scope"
            value={safeScopeIndex}
            disabled={busy}
            onChange={(event) => {
              setScopeIndex(Number(event.target.value))
              setError('')
              setCopied(false)
            }}
          >
            {scopes.map((scope, index) => (
              <option key={`${scope.schema}-${index}`} value={index}>
                {scopeLabel(scope, isEnglish)}
              </option>
            ))}
          </SelectInput>
        </Field>
      ) : null}
      <div className="native-bulk-import-target">
        <span>{isEnglish ? 'Target' : '目标路径'}</span>
        <code>{scopeInfo?.xpath ?? (isEnglish ? 'Unresolved' : '无法解析')}</code>
      </div>
    </div>
  )

  const inlineExamplePanel = (
    <div className="native-bulk-import-example-panel">
      <div className="native-bulk-import-example-head">
        <span>{isEnglish ? 'CSV example for this page and scope' : '当前页面与作用域的 CSV 示例'}</span>
        <Button
          variant="secondary"
          size="sm"
          icon={<Copy size={14} aria-hidden="true" />}
          disabled={!example?.csv}
          onClick={() => void copyText(example?.csv ?? '')}
        >
          {copied ? (isEnglish ? 'Copied' : '已复制') : (isEnglish ? 'Copy' : '复制')}
        </Button>
      </div>
      {schemaLoading && !example?.csv ? (
        <div className="native-bulk-import-loading">
          <SkeletonRows rows={3} />
        </div>
      ) : (
        <pre className="native-bulk-import-code">
          {example?.csv || (isEnglish ? 'Schema is unavailable.' : '架构不可用。')}
        </pre>
      )}
    </div>
  )

  return (
    <NativeBulkImportHeaderContext.Provider value={headerActions}>
      <Fragment key={refreshKey}>{children}</Fragment>

      <Modal
        open={importOpen}
        title={isEnglish ? 'Bulk Import' : '批量导入'}
        width={880}
        onClose={closeImport}
        footer={(
          <>
            <Button variant="secondary" onClick={closeImport} disabled={busy}>
              {isEnglish ? 'Cancel' : '取消'}
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={importDisabled}
              onClick={() => void runImport()}
            >
              {busy ? (isEnglish ? 'Importing…' : '正在导入…') : (isEnglish ? 'Import' : '导入')}
            </Button>
          </>
        )}
      >
        <div className="native-bulk-import">
          <p className="native-bulk-import-note">
            {isEnglish
              ? 'Paste CSV with a header row. The first column must be name. Entries are written to the candidate configuration one by one and are not committed. Existing names are rejected.'
              : '请粘贴包含表头的 CSV，首列必须为 name。条目逐个写入候选配置，不会自动提交；已存在的名称会被拒绝。'}
          </p>
          {offline ? (
            <Notice tone="warning">
              {isEnglish ? 'Offline: import is disabled until the device reconnects.' : '当前离线：设备重新连接后才能导入。'}
            </Notice>
          ) : null}
          {pageMeta}
          <Field
            label="CSV"
            htmlFor="native-bulk-import-csv"
            hint={isEnglish
              ? 'Use XML field paths as column names, [n] for arrays of entries, semicolons for member lists, and yes for an empty branch.'
              : '列名为 XML 字段路径；条目数组使用 [n] 索引，成员列表用分号分隔；空分支填 yes。'}
          >
            <Textarea
              id="native-bulk-import-csv"
              className="native-bulk-import-textarea"
              value={text}
              rows={10}
              spellCheck={false}
              disabled={busy}
              placeholder="name,ip-netmask,description,tag&#10;example-web-server,10.0.0.10/32,Example web server,web"
              onChange={(event) => {
                setText(event.target.value)
                setError('')
              }}
            />
          </Field>
          <div className="native-bulk-import-meta">
            <span className={parsed.error ? 'native-bulk-import-parse is-error' : 'native-bulk-import-parse'}>
              {parsed.error
                ? parsed.error
                : parsed.entries
                  ? (isEnglish
                    ? `${parsed.entries.length} entr${parsed.entries.length === 1 ? 'y' : 'ies'} ready`
                    : `已解析 ${parsed.entries.length} 个条目`)
                  : schemaLoading
                    ? (isEnglish ? 'Loading schema…' : '正在加载架构…')
                    : (isEnglish ? 'Paste CSV text to import.' : '请粘贴 CSV 文本。')}
            </span>
            <span className="native-bulk-import-meta-actions">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowInlineExample((value) => !value)}
              >
                {isEnglish ? 'Example' : '示例'}
              </Button>
              {text ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setText('')
                    setError('')
                  }}
                >
                  {isEnglish ? 'Clear' : '清空'}
                </Button>
              ) : null}
            </span>
          </div>
          {error ? <Notice tone="danger">{error}</Notice> : null}
          {showInlineExample ? inlineExamplePanel : null}
        </div>
      </Modal>

      <Modal
        open={exampleOpen}
        title={isEnglish ? 'CSV Example' : 'CSV 示例'}
        width={880}
        onClose={closeExample}
        footer={(
          <>
            <Button
              variant="primary"
              icon={<Copy size={14} aria-hidden="true" />}
              disabled={!example?.csv}
              onClick={() => void copyText(example?.csv ?? '')}
            >
              {copied ? (isEnglish ? 'Copied' : '已复制') : (isEnglish ? 'Copy Example' : '复制示例')}
            </Button>
            <Button variant="secondary" onClick={closeExample}>
              {isEnglish ? 'Close' : '关闭'}
            </Button>
          </>
        )}
      >
        <div className="native-bulk-import">
          <p className="native-bulk-import-note">
            {isEnglish
              ? 'Replace placeholder names and values before importing. The example never contains saved secrets.'
              : '导入前请替换示例中的占位名称和值；示例不包含任何已保存的密钥。'}
          </p>
          {pageMeta}
          <div className="native-bulk-import-example-panel">
            <div className="native-bulk-import-example-head">
              <span>
                {example?.source === 'curated'
                  ? (isEnglish ? 'Curated example' : '精选示例')
                  : (isEnglish ? 'Generated from the PAN-OS schema' : '根据 PAN-OS 架构生成')}
              </span>
              <Button
                variant="secondary"
                size="sm"
                icon={<Copy size={14} aria-hidden="true" />}
                disabled={!example?.csv}
                onClick={() => void copyText(example?.csv ?? '')}
              >
                {copied ? (isEnglish ? 'Copied' : '已复制') : (isEnglish ? 'Copy' : '复制')}
              </Button>
            </div>
            {schemaLoading && !example?.csv ? (
              <div className="native-bulk-import-loading">
                <SkeletonRows rows={4} />
              </div>
            ) : (
              <pre className="native-bulk-import-code">
                {example?.csv || (isEnglish ? 'Schema is unavailable.' : '架构不可用。')}
              </pre>
            )}
          </div>
          <div className="native-bulk-import-fields">
            <div>
              <strong>{isEnglish ? 'Required fields' : '必填字段'}</strong>
              <p>
                {schemaLoading && !example?.fields.required.length
                  ? (isEnglish ? 'Loading schema…' : '正在加载架构…')
                  : example?.fields.required.length
                    ? example.fields.required.join(', ')
                    : (isEnglish ? 'None at the top level; only the entry name is required.' : '顶层没有必填字段；仅 entry 名称必填。')}
              </p>
            </div>
            <div>
              <strong>{isEnglish ? 'Optional fields' : '可选字段'}</strong>
              <p>
                {example?.fields.optional.length
                  ? example.fields.optional.join(', ')
                  : (isEnglish ? 'None listed by the schema.' : '架构中未列出可选字段。')}
              </p>
            </div>
          </div>
          <p className="native-bulk-import-format-note">
            {isEnglish
              ? 'CSV format: name is the entry name; other columns are XML field paths. Arrays of members use semicolon-separated values (from=trust;untrust). Arrays of entries use [n] indexes and @name in the header (rules[0].@name). An empty branch can be selected with yes.'
              : 'CSV 格式：name 为条目名称，其他列为 XML 字段路径；成员数组用分号分隔（from=trust;untrust），条目数组使用 [n] 索引和 @name 表头（rules[0].@name）；空分支可用 yes 选择。'}
          </p>
        </div>
      </Modal>
    </NativeBulkImportHeaderContext.Provider>
  )
}
